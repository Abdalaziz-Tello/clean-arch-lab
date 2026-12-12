import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { NodeId, Trace } from '@arch-lab/core';
import { STAGES, edge } from '../src/geometry';
import { finalScene, haltFraction, planTrace } from '../src/plan';

const dirs = [resolve(__dirname, '../fixtures'), resolve(__dirname, '../../../labs/flutter-clean-arch/flow/fixtures')];
const fixtures: [string, Trace][] = dirs
  .filter((d) => existsSync(d))
  .flatMap((d) => readdirSync(d).filter((f) => f.endsWith('.json')).map((f) => [f, JSON.parse(readFileSync(resolve(d, f), 'utf8')) as Trace] as [string, Trace]));
const load = (name: string) => fixtures.find(([f]) => f === `${name}.json`)![1];

describe('every fixture', () => {
  it.each(fixtures)('%s plays without skipping a hop', (_, trace) => {
    const plan = planTrace(trace);
    expect(plan.skipped).toEqual([]);
    for (const n of trace.nodes) expect(STAGES[trace.stageId].nodes[n], `${n} drawn in ${trace.stageId}`).toBeDefined();
  });

  it.each(fixtures)('%s: the stop point matches stoppedAt', (_, trace) => {
    const plan = planTrace(trace);
    const end = finalScene(plan);
    if (!trace.stoppedAt) {
      expect(Object.values(end.nodes)).not.toContain('error');
      expect(plan.steps).toHaveLength(trace.hops.length);
      return;
    }
    // the stop node is the only error, and playback ends on the first failing hop
    const errors = Object.entries(end.nodes).filter(([, s]) => s === 'error').map(([n]) => n);
    expect(errors).toEqual([trace.stoppedAt.node]);
    if (trace.hops.length === 0) {
      expect(plan.steps).toHaveLength(0);
      expect(plan.start.nodes[trace.stoppedAt.node]).toBe('error');
    } else {
      // every hop plays; the last one is the stop
      expect(plan.steps).toHaveLength(trace.hops.length);
      const last = plan.steps[plan.steps.length - 1];
      expect(last.stops).toBe(true);
      const hop = trace.hops[trace.hops.length - 1];
      expect(last.halted).toBe(hop.status === 'fail');
      if (hop.status === 'fail') {
        // halted partway along the failing edge, red
        const L = STAGES[trace.stageId].nodes;
        const path = edge(L[hop.from]!, L[hop.to]!);
        const f = haltFraction(hop);
        expect(end.packet.at.x).toBeCloseTo(path.start.x + (path.end.x - path.start.x) * f);
        expect(end.packet.at.y).toBeCloseTo(path.start.y + (path.end.y - path.start.y) * f);
        expect(end.packet.status).toBe('fail');
      }
    }
    // nodes the packet never reached stay dim
    const visited = new Set<NodeId>(plan.steps.flatMap((s) => (s.halted ? [s.hop.from] : [s.hop.from, s.hop.to])));
    for (const n of trace.nodes) {
      if (!visited.has(n) && n !== trace.stoppedAt.node) expect(end.nodes[n], n).toBe('pending');
    }
  });
});

describe('scenarios', () => {
  it('a cache hit never reaches the server', () => {
    const plan = planTrace(load('stage3-cache-hit'));
    for (const s of plan.steps) {
      expect(s.hop.to).not.toBe('server');
      expect(s.arrive.nodes.server).toBe('pending');
    }
    expect(finalScene(plan).nodes.storage).toBe('reached');
  });

  it('offline breaks the server link, queues the check-in in local, and keeps going', () => {
    const plan = planTrace(load('stage4-offline'));
    const net = plan.steps.find((s) => s.hop.to === 'server')!;
    expect(net.halted).toBe(true);
    expect(net.stops).toBe(false);
    expect(net.arrive.linkDown).toBe(true);
    expect(net.arrive.packet.status).toBe('fail');
    const thrown = plan.steps.find((s) => s.hop.kind === 'return' && s.hop.status === 'fail')!;
    expect(thrown.halted).toBe(false); // an exception travels the whole edge, red
    expect(thrown.depart.packet.status).toBe('fail');
    const end = finalScene(plan);
    expect(end.linkDown).toBe(true);
    expect(end.nodes.server).toBe('pending');
    expect(end.badges.local).toBe('1 queued');
    expect(plan.steps).toHaveLength(load('stage4-offline').hops.length);
  });

  it('a failing response (401) does not break the link', () => {
    const end = finalScene(planTrace(load('stage1-failure')));
    expect(end.linkDown).toBe(false);
    expect(end.nodes.service).toBe('error');
  });

  it('a later ok request mends the link (sync)', () => {
    const plan = planTrace(load('stage4-sync'));
    const end = finalScene(plan);
    expect(end.linkDown).toBe(false);
    expect(end.nodes.server).toBe('reached');
    expect(end.badges).toEqual({});
  });

  it('directions: calls and requests go toward the server, returns and responses come back', () => {
    for (const [, trace] of fixtures) {
      const L = STAGES[trace.stageId].nodes;
      const col = (n: NodeId) => L[n]!.x * 1000 - L[n]!.y; // right first, then up
      for (const s of planTrace(trace).steps) {
        const out = s.hop.kind === 'call' || s.hop.kind === 'request' || s.hop.kind === 'write';
        const device = (n: NodeId) => n === 'local' || n === 'storage';
        if (device(s.hop.from) || device(s.hop.to)) continue; // device hops run down a column, not along the row
        expect(col(s.hop.to) > col(s.hop.from), `${s.hop.from}->${s.hop.to} ${s.hop.kind}`).toBe(out);
      }
    }
  });

  it('nodes light up behind the packet', () => {
    const plan = planTrace(load('stage5-success'));
    expect(plan.start.nodes.ui).toBe('active');
    expect(plan.start.nodes.server).toBe('pending');
    const toServer = plan.steps.find((s) => s.hop.to === 'server')!;
    expect(toServer.arrive.nodes.server).toBe('active');
    expect(toServer.arrive.nodes.remote).toBe('reached');
    const end = finalScene(plan);
    for (const n of load('stage5-success').nodes) {
      expect(end.nodes[n], n).toBe(n === 'local' || n === 'storage' ? 'pending' : 'reached');
    }
  });

  it('no node is left active once the packet has moved on', () => {
    for (const [, trace] of fixtures) {
      for (const st of planTrace(trace).steps) {
        const active = Object.entries(st.depart.nodes).filter(([, v]) => v === 'active').map(([n]) => n);
        expect(active, `${trace.stageId} hop ${st.index}`).toEqual([st.hop.from].filter((n) => st.depart.nodes[n] !== 'error'));
      }
    }
  });

  it('a stop with no hops marks the stop node at once', () => {
    const plan = planTrace(load('stage2-compile-error'));
    expect(plan.steps).toEqual([]);
    expect(plan.start.nodes.ui).toBe('error');
    expect(plan.start.packet.kind).toBe('none');
  });
});
