/**
 * Sample traces for FlowRenderer authors (flow/fixtures/<stage>-success.json, -failure.json), produced by the engine
 * from the reference solutions and the wrong solutions. Run with UPDATE_FIXTURES=1 to rewrite them.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeAll } from 'vitest';
import { emptyDevice, type Engine, type StageId } from '@arch-lab/core';
import { makeEngine, referenceState, installedThrough, wrongCases, LAB_DIR } from './harness';

export const FIXTURES: { stage: StageId; success: { scenario: string; online: boolean }; failure: { wrong: string } }[] = [
  { stage: 'stage1', success: { scenario: 'login_ok', online: true }, failure: { wrong: 'svc-decode-twice' } },
  { stage: 'stage2', success: { scenario: 'login_ok', online: true }, failure: { wrong: 'svc-decode-twice' } },
  { stage: 'stage3', success: { scenario: 'sessions_load', online: true }, failure: { wrong: 'svc-cache-key-mismatch' } },
  { stage: 'stage4', success: { scenario: 'sync', online: true }, failure: { wrong: 'checkin-no-catch' } },
  { stage: 'stage5', success: { scenario: 'sync', online: true }, failure: { wrong: 'bloc-uses-repo' } },
];

let engine: Engine;
beforeAll(async () => { engine = await makeEngine(); });

describe('flow fixtures', () => {
  for (const f of FIXTURES) {
    it(`${f.stage} fixtures are up to date`, () => {
      const lab = engine.lab;
      const stage = engine.stage(f.stage);
      const last = stage.steps.length - 1;
      const { files } = referenceState(lab, f.stage, last);
      const installed = installedThrough(lab, f.stage, true);
      const ok = engine.run({ stageId: f.stage, stepId: stage.steps[last].id, files, installed, online: f.success.online, scenarioId: f.success.scenario, device: emptyDevice(), locale: 'en' });
      const w = wrongCases(f.stage).find((x) => x.name === f.failure.wrong)!;
      // Played at the last step, so every layer is in the picture (earlier steps lock the later hops).
      const bad = engine.run({ stageId: f.stage, stepId: stage.steps[last].id, files: { ...files, ...w.files }, installed, online: w.spec.online ?? true, scenarioId: w.spec.scenario, device: emptyDevice(), locale: 'en' });
      expect(ok.trace.stoppedAt).toBeUndefined();
      expect(bad.trace.stoppedAt).toBeDefined();
      for (const [kind, trace] of [['success', ok.trace], ['failure', bad.trace]] as const) {
        const file = path.join(LAB_DIR, 'flow', 'fixtures', `${f.stage}-${kind}.json`);
        const text = JSON.stringify(trace, null, 2) + '\n';
        if (process.env.UPDATE_FIXTURES) fs.writeFileSync(file, text);
        expect(fs.readFileSync(file, 'utf8')).toBe(text);
      }
    });
  }
});
