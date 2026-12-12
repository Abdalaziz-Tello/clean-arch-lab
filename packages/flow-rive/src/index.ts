import type { FlowRenderer } from '@arch-lab/core';
import { RiveFlowRenderer, type FlowRiveOptions } from './renderer';

export { RiveFlowRenderer, DEFAULT_ROLES, TIMING, type FlowRiveOptions, type FlowTheme } from './renderer';
export { planTrace, finalScene, idleScene, haltFraction, HALT_AT, HALT_OFFLINE_AT, type Plan, type Step, type Scene, type NodeState } from './plan';
export { STAGES, edge, type StageLayout, type Point } from './geometry';

/** What lab.json's "flowRenderer" entry names: `{ "module": ".../flow-rive/dist/index.js", "export": "createFlowRenderer" }`. */
export function createFlowRenderer(opts?: FlowRiveOptions): FlowRenderer & Pick<RiveFlowRenderer, 'setTheme'> {
  return new RiveFlowRenderer(opts);
}
