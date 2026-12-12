// Turns a Trace into the steps the renderer plays: pure, no Rive, so the rules are unit-tested.
//
// Rules (agreed with the lab's simulator):
// - Hops play in order. A packet leaves `from`, travels the edge, and arrives at `to`.
// - Every hop plays. When trace.stoppedAt is set, the last hop is where execution died:
//   if that hop failed, the packet halts partway along its edge and turns red; if it was ok, it lands.
//   Either way stoppedAt.node then turns to error and stays so until reset.
//   With no hops at all, stoppedAt.node turns to error straight away.
// - A 'fail' hop before the last is recoverable and playback goes on:
//   - a request on the link to the server halts short and breaks that link (offline);
//     a later 'ok' hop across the link mends it;
//   - any other failing hop (an exception propagating up as a 'return') travels the whole edge as a red packet.
// - A 'write' that lands while the server link is broken is a queued item: its `from` node shows "n queued".
// - Nodes start dim (pending); a node is active while the packet sits in it and reached once the packet has left it
//   (also when the next hop starts somewhere else, e.g. a write to storage followed by service -> bloc).
import type { Hop, NodeId, Trace } from '@arch-lab/core';
import { STAGES, edge, lerp, stageNodes, type Point, type StageId } from './geometry';

export type NodeState = 'idle' | 'pending' | 'active' | 'reached' | 'error';
export type PacketKind = Hop['kind'] | 'none';

/** How far along its edge a halted packet stops. */
export const HALT_AT = 0.55;
/** A request that never arrived stops short of the cut drawn at the middle of the server link. */
export const HALT_OFFLINE_AT = 0.25;

export interface Scene {
  nodes: Partial<Record<NodeId, NodeState>>;
  badges: Partial<Record<NodeId, string>>;
  linkDown: boolean;
  /** labelBeside: the edge is not horizontal, so the label sits beside the packet instead of above it. */
  packet: { kind: PacketKind; status: 'ok' | 'fail'; label: string; at: Point; labelBeside: boolean };
}

export interface Step {
  hop: Hop;
  /** Index of the hop in trace.hops. */
  index: number;
  /** The scene as the packet sets off (packet at `start`). */
  depart: Scene;
  /** The scene once the hop has played out (packet at `end`). */
  arrive: Scene;
  /** True when the packet halts partway instead of reaching `to`. */
  halted: boolean;
  /** True on the hop where playback stops for good. */
  stops: boolean;
}

export interface Plan {
  stage: StageId;
  /** The scene before the first hop. */
  start: Scene;
  steps: Step[];
  /** Hops that could not be drawn (a node this stage does not have), with why. */
  skipped: { index: number; reason: string }[];
}

export interface PlanStrings {
  queued(n: number): string;
}

export const DEFAULT_STRINGS: PlanStrings = { queued: (n) => `${n} queued` };

const isNetwork = (h: Hop) => (h.from === 'server' || h.to === 'server') && (h.kind === 'request' || h.kind === 'response');
/** A failing request on the server link never arrived: the link is down. (A failing response did arrive.) */
const isOffline = (h: Hop) => isNetwork(h) && h.kind === 'request' && h.status === 'fail';

/** Where along its edge a halted hop's packet stops. */
export const haltFraction = (h: Hop) => (isOffline(h) ? HALT_OFFLINE_AT : HALT_AT);

const clone = (s: Scene): Scene => ({
  nodes: { ...s.nodes },
  badges: { ...s.badges },
  linkDown: s.linkDown,
  packet: { ...s.packet, at: { ...s.packet.at } },
});

/** The scene after reset(): every node neutral, no packet. */
export function idleScene(stage: StageId): Scene {
  const nodes: Partial<Record<NodeId, NodeState>> = {};
  for (const n of stageNodes(stage)) nodes[n] = 'idle';
  const ui = STAGES[stage].nodes.ui ?? { x: 0, y: 0 };
  return { nodes, badges: {}, linkDown: false, packet: { kind: 'none', status: 'ok', label: '', at: { ...ui }, labelBeside: false } };
}

export function planTrace(trace: Trace, strings: PlanStrings = DEFAULT_STRINGS): Plan {
  const stage = trace.stageId;
  const layout = STAGES[stage];
  const skipped: Plan['skipped'] = [];

  const start = idleScene(stage);
  for (const n of stageNodes(stage)) start.nodes[n] = 'pending';

  // the hops this stage can draw, and where playback stops
  const drawable: { hop: Hop; index: number }[] = [];
  trace.hops.forEach((hop, index) => {
    const a = layout.nodes[hop.from];
    const b = layout.nodes[hop.to];
    if (!a || !b) skipped.push({ index, reason: `${!a ? hop.from : hop.to} is not drawn in ${stage}` });
    else if (hop.from === hop.to) skipped.push({ index, reason: 'a hop from a node to itself' });
    else drawable.push({ hop, index });
  });
  const played = drawable;

  const first = played[0];
  if (first) {
    start.nodes[first.hop.from] = 'active';
    start.packet.at = { ...layout.nodes[first.hop.from]! };
  } else if (trace.stoppedAt && layout.nodes[trace.stoppedAt.node]) {
    start.nodes[trace.stoppedAt.node] = 'error';
  }

  const queued: Partial<Record<NodeId, number>> = {};
  const steps: Step[] = [];
  let scene = clone(start);

  played.forEach(({ hop, index }, i) => {
    const stops = trace.stoppedAt !== undefined && i === played.length - 1;
    const failing = hop.status === 'fail';
    const halted = failing && (stops || isOffline(hop));
    const path = edge(layout.nodes[hop.from]!, layout.nodes[hop.to]!);

    const depart = clone(scene);
    // the packet leaves from here; wherever it last rested is behind it now
    for (const [n, st] of Object.entries(depart.nodes)) if (st === 'active' && n !== hop.from) depart.nodes[n as NodeId] = 'reached';
    if (depart.nodes[hop.from] !== 'error') depart.nodes[hop.from] = 'active';
    if (isNetwork(hop) && !failing) depart.linkDown = false; // the link works again
    depart.packet = {
      kind: hop.kind,
      // a propagating exception is red all the way; a halting packet turns red where it halts
      status: failing && !halted ? 'fail' : 'ok',
      label: hop.label,
      at: path.start,
      labelBeside: Math.abs(path.end.y - path.start.y) > 0.5,
    };

    const arrive = clone(depart);
    if (halted) {
      arrive.packet.at = lerp(path.start, path.end, haltFraction(hop));
      arrive.packet.status = 'fail';
      if (isOffline(hop)) arrive.linkDown = true;
      if (stops) {
        if (arrive.nodes[hop.from] !== 'error') arrive.nodes[hop.from] = 'reached';
      }
    } else {
      arrive.packet.at = path.end;
      if (arrive.nodes[hop.from] !== 'error') arrive.nodes[hop.from] = 'reached';
      if (arrive.nodes[hop.to] !== 'error') arrive.nodes[hop.to] = 'active';
      if (hop.kind === 'write' && depart.linkDown && hop.status === 'ok') {
        const n = (queued[hop.from] ?? 0) + 1;
        queued[hop.from] = n;
        arrive.badges[hop.from] = strings.queued(n);
      }
    }
    if (stops && trace.stoppedAt && layout.nodes[trace.stoppedAt.node]) arrive.nodes[trace.stoppedAt.node] = 'error';
    // the path ends lit: the last node is reached, not left active
    if (!stops && i === played.length - 1 && arrive.nodes[hop.to] === 'active') arrive.nodes[hop.to] = 'reached';

    steps.push({ hop, index, depart, arrive, halted, stops });
    scene = arrive;
  });

  return { stage, start, steps, skipped };
}

/** The scene once the whole plan has played: what reduced motion and tests jump to. */
export function finalScene(plan: Plan): Scene {
  return plan.steps.length ? plan.steps[plan.steps.length - 1].arrive : plan.start;
}
