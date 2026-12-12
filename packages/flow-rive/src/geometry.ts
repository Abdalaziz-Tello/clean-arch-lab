// Where flow.riv draws each node, per stage. This mirrors labs/flutter-clean-arch/flow/rive/stages.rml;
// test/geometry.test.ts reads the markup and fails if the two drift apart.
import type { NodeId, Trace } from '@arch-lab/core';

export type StageId = Trace['stageId'];
export interface Point { x: number; y: number }

/** Every node box is 128 x 56, centred on its point. */
export const BOX = { w: 128, h: 56 } as const;
/** Columns sit at x = 92 + 208 * i; the device row sits under the network row. */
const col = (i: number) => 92 + 208 * i;
const TOP = 120;
const BOTTOM = 250;

export interface StageLayout {
  /** The artboard's name in flow.riv. */
  artboard: string;
  width: number;
  height: number;
  /** Centre of every node the stage draws. */
  nodes: Partial<Record<NodeId, Point>>;
}

export const STAGES: Record<StageId, StageLayout> = {
  stage1: {
    artboard: 'Stage 1', width: 600, height: 310,
    nodes: { ui: { x: col(0), y: TOP }, service: { x: col(1), y: TOP }, server: { x: col(2), y: TOP } },
  },
  stage2: {
    artboard: 'Stage 2', width: 808, height: 310,
    nodes: { ui: { x: col(0), y: TOP }, bloc: { x: col(1), y: TOP }, service: { x: col(2), y: TOP }, server: { x: col(3), y: TOP } },
  },
  stage3: {
    artboard: 'Stage 3', width: 808, height: 310,
    nodes: {
      ui: { x: col(0), y: TOP }, bloc: { x: col(1), y: TOP }, service: { x: col(2), y: TOP }, server: { x: col(3), y: TOP },
      storage: { x: col(2), y: BOTTOM },
    },
  },
  stage4: {
    artboard: 'Stage 4', width: 1016, height: 310,
    nodes: {
      ui: { x: col(0), y: TOP }, bloc: { x: col(1), y: TOP }, repo: { x: col(2), y: TOP }, remote: { x: col(3), y: TOP },
      server: { x: col(4), y: TOP }, local: { x: col(3), y: BOTTOM }, storage: { x: col(4), y: BOTTOM },
    },
  },
  stage5: {
    artboard: 'Stage 5', width: 1224, height: 310,
    nodes: {
      ui: { x: col(0), y: TOP }, bloc: { x: col(1), y: TOP }, usecase: { x: col(2), y: TOP }, repo: { x: col(3), y: TOP },
      remote: { x: col(4), y: TOP }, server: { x: col(5), y: TOP }, local: { x: col(4), y: BOTTOM }, storage: { x: col(5), y: BOTTOM },
    },
  },
};

/** The nodes a stage draws, in the contract's order. */
export function stageNodes(stage: StageId): NodeId[] {
  return Object.keys(STAGES[stage].nodes) as NodeId[];
}

/**
 * Where the straight line between two box centres leaves the first box and enters the second:
 * the edge the markup draws, and the path a packet takes.
 */
export function edge(a: Point, b: Point): { start: Point; end: Point } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.min(dx ? BOX.w / 2 / Math.abs(dx) : Infinity, dy ? BOX.h / 2 / Math.abs(dy) : Infinity);
  return {
    start: { x: a.x + dx * t, y: a.y + dy * t },
    end: { x: b.x - dx * t, y: b.y - dy * t },
  };
}

/** A point `f` of the way from `a` to `b`. */
export const lerp = (a: Point, b: Point, f: number): Point => ({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f });
