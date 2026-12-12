// TRACE CONTRACT — fixed and shared with renderer authors (SVG, Rive). Do not change.
export type NodeId = 'ui' | 'bloc' | 'usecase' | 'repo' | 'service' | 'remote' | 'local' | 'server' | 'storage';

export interface Hop {
  from: NodeId;
  to: NodeId;
  kind: 'call' | 'return' | 'request' | 'response' | 'read' | 'write';
  status: 'ok' | 'fail';
  label: string;
  packetId?: string;
}

export interface Trace {
  stageId: 'stage1' | 'stage2' | 'stage3' | 'stage4' | 'stage5';
  nodes: NodeId[];
  nodeLabels: Record<NodeId, string>;
  hops: Hop[];
  stoppedAt?: { node: NodeId; reason: string };
}

export interface FlowRenderer {
  mount(el: HTMLElement, stageId: Trace['stageId']): Promise<void>;
  play(trace: Trace, opts?: { speed?: number }): Promise<void>;
  reset(): void;
  destroy(): void;
}
