import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadLab, createEngine, enterStage, emptyDevice, type ResolvedLab, type Engine, type StageFiles, type StageId, type LabDefinition } from '@arch-lab/core';
import { nodeParser } from '../../../packages/core/test/parser-node';

export const LAB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export async function loadFsLab(): Promise<ResolvedLab> {
  const def = JSON.parse(fs.readFileSync(path.join(LAB_DIR, 'lab.json'), 'utf8')) as LabDefinition;
  return loadLab(def, async (p) => fs.readFileSync(path.join(LAB_DIR, p), 'utf8'));
}

export async function makeEngine(): Promise<Engine> {
  return createEngine(await loadFsLab(), await nodeParser());
}

function readTree(dir: string): StageFiles {
  const out: StageFiles = {};
  if (!fs.existsSync(dir)) return out;
  const walk = (d: string) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else if (e.name.endsWith('.dart')) out[path.relative(dir, full).split(path.sep).join('/')] = fs.readFileSync(full, 'utf8');
    }
  };
  walk(dir);
  return out;
}

/** Reference solution files of a stage (final versions), keyed by project path. */
export function solutionFiles(stageId: string): StageFiles {
  return readTree(path.join(LAB_DIR, 'solutions', stageId));
}

/** Packages installed by the end of `stageId` (all allowed packages of it and earlier stages). */
export function installedThrough(lab: ResolvedLab, stageId: StageId, includeCurrent: boolean): string[] {
  const out: string[] = [];
  for (const s of lab.stages) {
    if (s.id === stageId) { if (includeCurrent) out.push(...s.allowedPackages); break; }
    out.push(...s.allowedPackages);
  }
  return out;
}

/**
 * Workspace at a step of the reference walk-through: the stage starts from the previous stage's
 * reference solution (carry-forward), then files edited in steps <= stepIndex take the reference version.
 */
export function referenceState(lab: ResolvedLab, stageId: StageId, stepIndex: number): { files: StageFiles; byStage: Partial<Record<StageId, StageFiles>> } {
  const byStage: Partial<Record<StageId, StageFiles>> = {};
  for (const s of lab.stages) {
    const start = enterStage(lab, s.id, byStage);
    const sol = solutionFiles(s.id);
    const lastStep = s.id === stageId ? stepIndex : s.steps.length - 1;
    const files = { ...start };
    for (let i = 0; i <= lastStep; i++) {
      const step = s.steps[i];
      for (const [p, access] of Object.entries(step.files)) if (access === 'edit' && sol[p] != null) files[p] = sol[p];
      Object.assign(files, readTree(path.join(LAB_DIR, 'solutions', s.id, '_steps', step.id)));
    }
    byStage[s.id] = files;
    if (s.id === stageId) return { files, byStage };
  }
  throw new Error('unknown stage ' + stageId);
}

export function wrongCases(stageId: string): { name: string; dir: string; spec: WrongSpec; files: StageFiles }[] {
  const root = path.join(LAB_DIR, 'wrong', stageId);
  if (!fs.existsSync(root)) return [];
  return fs.readdirSync(root).filter((n) => fs.existsSync(path.join(root, n, 'case.json'))).map((name) => {
    const dir = path.join(root, name);
    return { name, dir, spec: JSON.parse(fs.readFileSync(path.join(dir, 'case.json'), 'utf8')) as WrongSpec, files: readTree(dir) };
  });
}

export interface WrongSpec {
  /** Step at which the wrong code is run. */
  step: string;
  description: string;
  /** Packages to leave out (to test missing-package errors). */
  uninstall?: string[];
  scenario?: string;
  online?: boolean;
  /** Each listed check must have this status, and its message must contain `message` (English). */
  expect: { check: string; status: 'fail' | 'unverified'; message?: string }[];
  /** Expected stop reason substring in the predicted trace. */
  stop?: string;
  /** Expected compile diagnostic code. */
  diagnostic?: string;
}

export { emptyDevice };
