import { describe, it, expect, beforeAll } from 'vitest';
import { validateLab, enterStage, emptyDevice, type Engine, type ResolvedLab } from '@arch-lab/core';
import { makeEngine, referenceState, installedThrough, wrongCases } from './harness';

let engine: Engine;
let lab: ResolvedLab;
beforeAll(async () => { engine = await makeEngine(); lab = engine.lab; });

describe('lab definition', () => {
  it('validates', () => { expect(validateLab(lab)).toEqual([]); });
});

const STAGES = ['stage1', 'stage2', 'stage3', 'stage4', 'stage5'] as const;

for (const stageId of STAGES) {
  describe(`${stageId} reference solution`, () => {
    it('starters compile (no diagnostics) once the stage packages are installed', () => {
      const { byStage } = referenceState(lab, stageId, 0);
      const start = enterStage(lab, stageId, byStage);
      const d = engine.analyze({ files: start, installed: installedThrough(lab, stageId, true) });
      expect(d.map((x) => `${x.file}:${x.line} ${x.message}`)).toEqual([]);
    });

    it('every step passes all its checks with the reference code', () => {
      const stage = engine.stage(stageId);
      stage.steps.forEach((step, i) => {
        const { files } = referenceState(lab, stageId, i);
        const r = engine.run({ stageId, stepId: step.id, files, installed: installedThrough(lab, stageId, true), online: true, device: emptyDevice(), locale: 'en' });
        const bad = r.checks.filter((c) => c.status !== 'pass').map((c) => `${step.id}/${c.id}: ${c.status} ${c.message}`);
        expect(bad, `step ${step.id}`).toEqual([]);
        expect(r.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
        expect(r.stepComplete).toBe(true);
        expect(r.trace.stoppedAt, `${step.id} trace`).toBeUndefined();
      });
    });

    it('the starter code does not pass any step that asks for edits', () => {
      const stage = engine.stage(stageId);
      const { byStage } = referenceState(lab, stageId, 0);
      const start = enterStage(lab, stageId, byStage);
      stage.steps.forEach((step) => {
        if (!Object.values(step.files).includes('edit')) return;
        const r = engine.run({ stageId, stepId: step.id, files: start, installed: installedThrough(lab, stageId, true), online: true, device: emptyDevice(), locale: 'en' });
        expect(r.stepComplete, `starter must not complete ${step.id}`).toBe(false);
      });
    });

    it('all scenarios complete online and offline at the last step', () => {
      const stage = engine.stage(stageId);
      const last = stage.steps.length - 1;
      const { files } = referenceState(lab, stageId, last);
      for (const sc of stage.scenarios) for (const online of [true, false]) {
        const r = engine.run({ stageId, stepId: stage.steps[last].id, files, installed: installedThrough(lab, stageId, true), online, scenarioId: sc.id, device: emptyDevice(), locale: 'en' });
        expect(r.trace.stoppedAt, `${sc.id} online=${online}: ${r.trace.stoppedAt?.reason}`).toBeUndefined();
        expect(r.trace.hops.length).toBeGreaterThan(0);
      }
    });
  });

  describe(`${stageId} wrong solutions`, () => {
    for (const w of wrongCases(stageId)) {
      it(`${w.name}: ${w.spec.description}`, () => {
        const stage = engine.stage(stageId);
        const idx = stage.steps.findIndex((s) => s.id === w.spec.step);
        expect(idx).toBeGreaterThanOrEqual(0);
        const { files } = referenceState(lab, stageId, idx);
        const installed = installedThrough(lab, stageId, true).filter((p) => !(w.spec.uninstall ?? []).includes(p));
        const r = engine.run({ stageId, stepId: w.spec.step, files: { ...files, ...w.files }, installed, online: w.spec.online ?? true, scenarioId: w.spec.scenario, device: emptyDevice(), locale: 'en' });
        expect(r.stepComplete).toBe(false);
        for (const e of w.spec.expect) {
          const c = r.applied.find((x) => x.id === e.check);
          expect(c, `check ${e.check} evaluated`).toBeDefined();
          expect(c!.status, `${e.check}: ${c!.message}`).toBe(e.status);
          if (e.message) expect(c!.message).toContain(e.message);
        }
        if (w.spec.stop) expect(r.trace.stoppedAt?.reason ?? '').toContain(w.spec.stop);
        if (w.spec.diagnostic) expect(r.diagnostics.map((d) => d.code)).toContain(w.spec.diagnostic);
      });
    }
  });
}
