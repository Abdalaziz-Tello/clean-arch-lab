import { ArchLabElement, defineArchLab } from './arch-lab';

export { ArchLabElement, defineArchLab, type OnRunHook } from './arch-lab';
export { SvgFlowRenderer, STAGE_NODES } from './flow-svg';
export { LocalStorageAdapter, RestStorageAdapter, LoginError, type StorageAdapter, type AuthAdapter, type ActivityLogger, type ActivityEvent, type SavedSession, type RunSnapshot, type LabUser } from './session';
export { createVpsLabBotAdapter, type VpsLabBotOptions, type VpsLabBotAdapter } from './adapters/vps-lab-bot';
export type { FlowRenderer, Trace, Hop, NodeId } from '@arch-lab/core';

defineArchLab();

declare global {
  interface HTMLElementTagNameMap { 'arch-lab': ArchLabElement }
}
