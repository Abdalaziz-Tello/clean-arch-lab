import type { LabDefinition, Locale, ServerDefinition, StageDefinition, StageId, CheckDefinition } from './lab-schema';

export interface ResolvedLab extends Omit<LabDefinition, 'stages' | 'server' | 'strings'> {
  stages: StageDefinition[];
  server: ServerDefinition;
  strings: Partial<Record<Locale, Record<string, string>>>;
}

export type FetchText = (path: string) => Promise<string>;

/**
 * Resolve a lab: inline stage files, starters, server fixtures and strings referenced by path.
 * `fetchText` receives paths relative to lab.json (the element passes a URL-based fetcher, tests pass fs).
 */
export async function loadLab(def: LabDefinition, fetchText: FetchText): Promise<ResolvedLab> {
  const json = async <T>(p: string): Promise<T> => JSON.parse(await fetchText(p)) as T;
  const stages: StageDefinition[] = [];
  for (const s of def.stages) {
    const st: StageDefinition = typeof s === 'string' ? await json<StageDefinition>(s) : structuredClone(s);
    for (const f of Object.values(st.files)) if (f.content == null && f.starter) f.content = await fetchText(f.starter);
    stages.push(st);
  }
  const server = typeof def.server === 'string' ? await json<ServerDefinition>(def.server) : def.server;
  const strings: ResolvedLab['strings'] = {};
  for (const [k, v] of Object.entries(def.strings ?? {})) strings[k as Locale] = typeof v === 'string' ? await json<Record<string, string>>(v) : v;
  return { ...def, stages, server, strings };
}

/** Static validation for lab authors. Returns human-readable problems (empty when valid). */
export function validateLab(lab: ResolvedLab): string[] {
  const errs: string[] = [];
  const stepIds = new Set<string>();
  const stageIds = new Set<string>();
  for (const st of lab.stages) {
    if (stageIds.has(st.id)) errs.push(`duplicate stage id ${st.id}`);
    stageIds.add(st.id);
    const checkIds = new Set<string>();
    const allChecks: CheckDefinition[] = [];
    for (const c of st.checks ?? []) { if (checkIds.has(c.id)) errs.push(`${st.id}: duplicate check id ${c.id}`); checkIds.add(c.id); allChecks.push(c); }
    for (const step of st.steps) {
      if (stepIds.has(step.id)) errs.push(`duplicate step id ${step.id}`);
      stepIds.add(step.id);
      for (const f of Object.keys(step.files)) if (!st.files[f] && f !== 'pubspec.yaml') errs.push(`${step.id}: file ${f} is not declared in ${st.id}.files`);
      for (const c of step.checks) {
        if (typeof c === 'string') { if (!checkIds.has(c)) errs.push(`${step.id}: unknown check ${c}`); }
        else { if (checkIds.has(c.id)) errs.push(`${step.id}: duplicate check id ${c.id}`); checkIds.add(c.id); allChecks.push(c); }
      }
      if (step.scenario && !st.scenarios.some((s) => s.id === step.scenario)) errs.push(`${step.id}: unknown scenario ${step.scenario}`);
      for (const o of step.outputs ?? []) if (!['console', 'flow', 'network', 'storage', 'terminal', 'problems', 'jobs'].includes(o)) errs.push(`${step.id}: unknown output panel ${o}`);
    }
    for (const c of allChecks) {
      if ('file' in c && typeof c.file === 'string' && !st.files[c.file]) errs.push(`${st.id}: check ${c.id} uses undeclared file ${c.file}`);
      if (c.type === 'scenario' && !st.scenarios.some((s) => s.id === c.scenario)) errs.push(`${st.id}: check ${c.id} uses unknown scenario ${c.scenario}`);
    }
    const ownSteps = new Set(st.steps.map((s) => s.id));
    const walk = (hops: StageDefinition['scenarios'][number]['hops'], sc: string) => {
      for (const h of hops) {
        if (!ownSteps.has(h.step)) errs.push(`${st.id}/${sc}: hop uses unknown step ${h.step}`);
        if (!st.nodes.includes(h.from) || !st.nodes.includes(h.to)) errs.push(`${st.id}/${sc}: hop ${h.from}->${h.to} uses a node not in this stage`);
        for (const g of h.gate ?? []) if (!checkIds.has(g)) errs.push(`${st.id}/${sc}: hop gate ${g} is not a check id`);
        if (h.action && 'ref' in h.action && !st.files[h.action.ref.file]) errs.push(`${st.id}/${sc}: hop ref uses undeclared file ${h.action.ref.file}`);
        if (h.action?.type === 'forEachQueued') walk(h.action.hops, sc);
      }
    };
    for (const sc of st.scenarios) {
      walk(sc.hops, sc.id);
      for (const s of sc.setup ?? []) if (!st.scenarios.some((x) => x.id === s.split('@')[0]) || !/^[^@]+(@(online|offline))?$/.test(s)) errs.push(`${st.id}/${sc.id}: unknown setup scenario ${s}`);
    }
    for (const [p, f] of Object.entries(st.files)) {
      if (f.content == null && !f.snapshotOf && !f.movedFrom) errs.push(`${st.id}: ${p} has no starter`);
      if (f.snapshotOf && !lab.stages.some((x) => x.id === f.snapshotOf!.stage)) errs.push(`${st.id}: ${p} snapshots unknown stage`);
    }
  }
  return errs;
}

export function findCheck(stage: StageDefinition, id: string): CheckDefinition | undefined {
  return stage.checks?.find((c) => c.id === id) ?? stage.steps.flatMap((s) => s.checks).find((c): c is CheckDefinition => typeof c !== 'string' && c.id === id);
}

export function stepChecks(stage: StageDefinition, stepId: string): CheckDefinition[] {
  const step = stage.steps.find((s) => s.id === stepId);
  if (!step) return [];
  return step.checks.map((c) => (typeof c === 'string' ? findCheck(stage, c)! : c)).filter(Boolean);
}

// ------------------------------------------------------------------ workspace

/** Code of one stage: path -> content. */
export type StageFiles = Record<string, string>;

/**
 * Files at the start of a stage.
 * - lab-owned files take the stage starter;
 * - student files carry the previous stage's code (from `movedFrom` if set), else the starter;
 * - `snapshotOf` files copy another file as it was at the end of an earlier stage;
 * - imports in carried code are rewritten when files moved.
 */
export function enterStage(lab: ResolvedLab, stageId: StageId, byStage: Partial<Record<StageId, StageFiles>>): StageFiles {
  const idx = lab.stages.findIndex((s) => s.id === stageId);
  const stage = lab.stages[idx];
  const prev = idx > 0 ? byStage[lab.stages[idx - 1].id] : undefined;
  const out: StageFiles = {};
  const moves = new Map<string, string>(); // old -> new
  for (const [path, f] of Object.entries(stage.files)) if (f.movedFrom) moves.set(f.movedFrom, path);
  for (const [path, f] of Object.entries(stage.files)) {
    if (f.snapshotOf) {
      out[path] = byStage[f.snapshotOf.stage]?.[f.snapshotOf.path] ?? lab.stages.find((s) => s.id === f.snapshotOf!.stage)?.files[f.snapshotOf.path]?.content ?? '';
      continue;
    }
    if (f.owner === 'lab' || !prev) { out[path] = f.content ?? ''; continue; }
    const from = f.movedFrom ?? path;
    if (prev[from] != null) out[path] = rewriteImports(prev[from], from, path, moves, lab.appPackage);
    else out[path] = f.content ?? '';
  }
  return out;
}

/** Rewrite import URIs of a file that moved from `oldPath` to `newPath`, given the set of moved files. */
export function rewriteImports(src: string, oldPath: string, newPath: string, moves: Map<string, string>, app: string): string {
  return src.replace(/^(\s*(?:import|export)\s+)(['"])([^'"]+)\2/gm, (whole, pre: string, q: string, uri: string) => {
    const pkg = `package:${app}/`;
    let target: string | undefined;
    if (uri.startsWith(pkg)) target = 'lib/' + uri.slice(pkg.length);
    else if (!/^(package|dart):/.test(uri)) target = joinPath(dirname(oldPath), uri);
    if (!target) return whole;
    const moved = moves.get(target) ?? target;
    if (moved === target && oldPath === newPath) return whole;
    const next = uri.startsWith(pkg) ? pkg + moved.replace(/^lib\//, '') : relative(dirname(newPath), moved);
    return `${pre}${q}${next}${q}`;
  });
}

const dirname = (p: string) => p.split('/').slice(0, -1).join('/');
function joinPath(dir: string, rel: string): string {
  const parts = dir ? dir.split('/') : [];
  for (const s of rel.split('/')) { if (s === '..') parts.pop(); else if (s !== '.') parts.push(s); }
  return parts.join('/');
}
function relative(fromDir: string, to: string): string {
  const a = fromDir.split('/').filter(Boolean);
  const b = to.split('/').filter(Boolean);
  let i = 0;
  while (i < a.length && i < b.length - 1 && a[i] === b[i]) i++;
  const up = a.length - i;
  return (up ? '../'.repeat(up) : '') + b.slice(i).join('/');
}
