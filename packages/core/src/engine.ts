import type { CodeRef, Locale, StageDefinition, StageId } from './lab-schema';
import type { DartParser, Diagnostic } from './parser';
import { buildProject, type Project } from './project';
import { runCheck, jobsOf, type CheckResult, type CheckEnv } from './checks';
import { findCheck, stepChecks, type ResolvedLab, type StageFiles } from './lab';
import { simulate, type Packet, type ConsoleLine, type SimEnv } from './simulate';
import { emptyDevice, type DeviceState } from './device';
import { makeT } from './strings';
import { renderPubspec, runTerminal, type PubResult } from './pub';
import { MockServer } from './server';
import { buildRequest, locate, findStorageCall } from './request';
import { resolveReceiverType } from './project';
import type { Trace } from './trace';

export interface RunInput {
  stageId: StageId;
  stepId: string;
  files: StageFiles;
  installed: string[];
  online: boolean;
  scenarioId?: string;
  device: DeviceState;
  locale: Locale;
}

export interface CompareRow { key: string; http: string; dio: string }
export interface CompareResult { http?: Packet; dio?: Packet; rows: CompareRow[]; error?: string }
export interface JobsResult { class: string; file: string; jobs: { kind: string; evidence: string[] }[] }

export interface RunResult {
  /** Always true: the output is predicted from static analysis, not executed. */
  prediction: true;
  stageId: StageId;
  stepId: string;
  scenarioId?: string;
  online: boolean;
  diagnostics: Diagnostic[];
  /** Checks of the current step. */
  checks: CheckResult[];
  /** Every check evaluated in this run (step checks and hop gates). */
  applied: CheckResult[];
  stepComplete: boolean;
  trace: Trace;
  packets: Packet[];
  console: ConsoleLine[];
  device: DeviceState;
  compare?: CompareResult;
  jobs?: JobsResult;
  /** Reviewer notes appended by the host's onRun hook. */
  notes?: string[];
}

export interface Engine {
  lab: ResolvedLab;
  stage(id: StageId): StageDefinition;
  /** Files including the generated pubspec.yaml. */
  withPubspec(files: StageFiles, installed: string[]): StageFiles;
  analyze(input: Pick<RunInput, 'files' | 'installed'>): Diagnostic[];
  run(input: RunInput): RunResult;
  terminal(command: string, stageId: StageId, installed: string[]): PubResult;
}

export function createEngine(lab: ResolvedLab, parser: DartParser, opts: { now?: string } = {}): Engine {
  const now = opts.now ?? '2026-12-11T09:00:00.000';
  const stageOf = (id: StageId) => {
    const s = lab.stages.find((x) => x.id === id);
    if (!s) throw new Error(`unknown stage ${id}`);
    return s;
  };
  const withPubspec = (files: StageFiles, installed: string[]) => ({ ...files, 'pubspec.yaml': renderPubspec(lab, installed) });
  const project = (files: StageFiles, installed: string[]): Project =>
    buildProject(parser, withPubspec(files, installed), { appPackage: lab.appPackage, installed: [...lab.preinstalled, ...installed] });

  function run(input: RunInput): RunResult {
    const stage = stageOf(input.stageId);
    const stepIndex = stage.steps.findIndex((s) => s.id === input.stepId);
    const step = stage.steps[stepIndex];
    if (!step) throw new Error(`unknown step ${input.stepId}`);
    const p = project(input.files, input.installed);
    const t = makeT(input.locale, lab.strings);
    const cache = new Map<string, CheckResult>();
    const inFlight = new Set<string>();
    const server = new MockServer(lab.server, emptyDevice());

    const simEnv: SimEnv = {
      lab: lab as never, stage, stepIndex, project: p, server: lab.server, locale: input.locale, now, t,
      check: (id) => check(id),
    };
    const env: CheckEnv = {
      project: p, stage, locale: input.locale, serverBaseUrl: lab.server.baseUrl, t,
      sample: (path) => server.sample(path),
      runScenario: (id, online) => {
        const r = simulate(simEnv, id, online, emptyDevice(), { silent: true });
        return { complete: r.complete, reason: r.trace.stoppedAt?.reason };
      },
    };
    function check(id: string): CheckResult {
      const hit = cache.get(id);
      if (hit) return hit;
      const def = findCheck(stage, id);
      if (!def) return { id, status: 'unverified', label: id, message: `unknown check ${id}` };
      if (inFlight.has(id)) return { id, status: 'unverified', label: id, message: 'check depends on itself' };
      inFlight.add(id);
      const r = runCheck(def, env);
      inFlight.delete(id);
      cache.set(id, r);
      return r;
    }

    const checks = stepChecks(stage, step.id).map((c) => check(c.id));
    const scenarioId = input.scenarioId ?? step.scenario ?? stage.scenarios[0]?.id;
    const sim = scenarioId
      ? simulate(simEnv, scenarioId, input.online, input.device)
      : { trace: { stageId: stage.id, nodes: stage.nodes, nodeLabels: {} as Trace['nodeLabels'], hops: [] }, packets: [], console: [], device: input.device, complete: true, lockedHops: 0 };

    const result: RunResult = {
      prediction: true, stageId: stage.id, stepId: step.id, scenarioId, online: input.online,
      diagnostics: p.diagnostics, checks, applied: [...cache.values()],
      stepComplete: checks.length > 0 && checks.every((c) => c.status === 'pass'),
      trace: sim.trace, packets: sim.packets, console: sim.console, device: sim.device,
    };
    if (step.panels?.includes('compare') && stage.compare) result.compare = compare(p, stage, input);
    if (step.panels?.includes('jobs') && stage.jobs) result.jobs = jobs(p, stage.jobs);
    return result;
  }

  function compare(p: Project, stage: StageDefinition, input: RunInput): CompareResult {
    const sc = stage.scenarios.find((s) => s.id === stage.compare!.scenario);
    const inputs = { now, ...(sc?.inputs ?? {}) };
    const errSc = stage.scenarios.find((s) => s.id === stage.compare!.errorScenario);
    const one = (ref: CodeRef) => {
      const at = locate(p, ref);
      if ('error' in at) return { error: at.error };
      const b = buildRequest(p, at, inputs, input.device, now);
      if ('error' in b) return { error: b.error };
      const res = new MockServer(lab.server, emptyDevice()).handle(b.request, true);
      let errStatus: number | undefined;
      if (errSc) {
        const be = buildRequest(p, at, { now, ...(errSc.inputs ?? {}) }, input.device, now);
        if (!('error' in be)) errStatus = new MockServer(lab.server, emptyDevice()).handle(be.request, true).status;
      }
      const packet: Packet = {
        id: ref.file, client: b.client, method: b.request.method, url: b.request.url, requestHeaders: b.request.headers, requestBody: b.request.body, bodyKind: b.request.bodyKind,
        status: res.status || undefined, responseBody: res.body, responseHeaders: res.headers, error: res.networkError, timeMs: res.latency, timeout: b.timeout, source: { file: ref.file, line: b.call.line },
      };
      return { b, packet, errStatus, at };
    };
    const h = one(stage.compare!.http);
    const d = one(stage.compare!.dio);
    if ('error' in h || 'error' in d) return { rows: [], error: ('error' in h ? h.error : '') || ('error' in d ? d.error : '') };
    const rows: CompareRow[] = [
      { key: 'compare.url', http: h.packet.url, dio: d.b.baseUrl != null ? `${d.b.baseUrl} + ${d.b.path}` : d.packet.url },
      { key: 'compare.baseUrl', http: 'compare.http.baseUrl', dio: d.b.baseUrl ? `BaseOptions(baseUrl: '${d.b.baseUrl}')` : 'compare.dio.noBaseUrl' },
      { key: 'compare.body', http: h.b.request.bodyKind === 'json' ? 'compare.http.bodyJson' : h.b.request.bodyKind === 'text' ? 'compare.http.bodyText' : h.b.request.bodyKind, dio: 'compare.dio.body' },
      { key: 'compare.decode', http: h.b.decodesManually ? 'compare.http.decode' : 'compare.http.noDecode', dio: d.b.decodesManually ? 'compare.dio.decodeTwice' : 'compare.dio.decode' },
      { key: 'compare.401', http: h.at.method.statusGuard ? 'compare.http.401guarded' : 'compare.http.401', dio: 'compare.dio.401' },
      { key: 'compare.headers', http: Object.keys(h.b.request.headers).join(', ') || '-', dio: d.b.interceptorHeaders.length ? `interceptor: ${d.b.interceptorHeaders.join(', ')}` : Object.keys(d.b.request.headers).join(', ') || '-' },
      { key: 'compare.timeout', http: 'compare.http.timeout', dio: d.b.timeout ? `connectTimeout: ${d.b.timeout}` : 'compare.dio.noTimeout' },
      { key: 'compare.status', http: `${h.packet.status ?? h.packet.error}${h.errStatus ? ` / ${h.errStatus}` : ''}`, dio: `${d.packet.status ?? d.packet.error}${d.errStatus ? ` / ${d.errStatus}` : ''}` },
    ];
    return { http: h.packet, dio: d.packet, rows };
  }

  function jobs(p: Project, j: { file: string; class: string }): JobsResult {
    const f = p.files.get(j.file);
    const cls = f?.classes.find((c) => c.name === j.class);
    if (!f || !cls) return { class: j.class, file: j.file, jobs: [] };
    const kinds = jobsOf(p, f, cls);
    const evidence: Record<string, string[]> = { network: [], storage: [] };
    for (const m of [...cls.constructors, ...cls.methods]) {
      for (const c of m.calls) {
        const t = resolveReceiverType(p, { file: f, cls, method: m }, c);
        if (t === 'Dio' || t === 'Client' || t === 'package:http') evidence.network.push(`${m.name}(): ${c.callee}(${c.args[0]?.text ?? ''}) · line ${c.line}`);
        if (t === 'SharedPreferences' || t === 'FlutterSecureStorage') evidence.storage.push(`${m.name}(): ${c.callee}(${c.args[0]?.text ?? ''}) · line ${c.line}`);
      }
    }
    void findStorageCall;
    return { class: j.class, file: j.file, jobs: kinds.map((k) => ({ kind: k, evidence: evidence[k] ?? [] })) };
  }

  return {
    lab,
    stage: stageOf,
    withPubspec,
    analyze: (input) => project(input.files, input.installed).diagnostics,
    run,
    terminal: (command, stageId, installed) => runTerminal(command, lab, stageOf(stageId), installed),
  };
}
