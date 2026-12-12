import type { Condition, HopSpec, Locale, Scenario, ServerDefinition, StageDefinition, LabDefinition } from './lab-schema';
import type { Hop, NodeId, Trace } from './trace';
import type { Project } from './project';
import type { CheckResult } from './checks';
import { blocHandler, emitsOf } from './checks';
import { loc, fill } from './i18n';
import { cloneDevice, readQueue, type DeviceState } from './device';
import { MockServer, type HttpResponse } from './server';
import { buildRequest, findStorageCall, locate, modelReads, type BuiltRequest, type Located } from './request';
import { evalNodes, UNKNOWN } from './eval';

export const ALL_NODES: NodeId[] = ['ui', 'bloc', 'usecase', 'repo', 'service', 'remote', 'local', 'server', 'storage'];

export interface Packet {
  id: string;
  client: 'http' | 'dio';
  method: string;
  url: string;
  requestHeaders: Record<string, string>;
  requestBody?: unknown;
  bodyKind: string;
  status?: number;
  statusText?: string;
  responseHeaders?: Record<string, string>;
  responseBody?: unknown;
  /** Exception text the client throws (connection error, bad response with dio). */
  error?: string;
  timeMs: number;
  timeout?: string;
  source: { file: string; line: number };
}

export interface ConsoleLine { kind: 'info' | 'state' | 'print' | 'http' | 'storage' | 'error' | 'stop' | 'ok' | 'note'; text: string; file?: string; line?: number }

export interface SimulationResult {
  trace: Trace;
  packets: Packet[];
  console: ConsoleLine[];
  device: DeviceState;
  complete: boolean;
  /** Hops not shown yet because their step is not reached. */
  lockedHops: number;
}

export interface SimEnv {
  lab: LabDefinition;
  stage: StageDefinition;
  stepIndex: number;
  project: Project;
  server: ServerDefinition;
  locale: Locale;
  /** Evaluate a stage-level check by id (cached by the caller). */
  check(id: string): CheckResult;
  t(key: string, vars?: Record<string, string | number | undefined>): string;
  now: string;
}

const STATUS_TEXT: Record<number, string> = { 200: 'OK', 201: 'Created', 400: 'Bad Request', 401: 'Unauthorized', 404: 'Not Found', 405: 'Method Not Allowed', 500: 'Internal Server Error' };

interface Ctx {
  online: boolean;
  device: DeviceState;
  conds: Set<Condition>;
  inputs: Record<string, string>;
  hops: Hop[];
  packets: Packet[];
  console: ConsoleLine[];
  stopped?: { node: NodeId; reason: string };
  pendingError?: { node: NodeId; reason: string };
  lastResponse?: HttpResponse;
  lastError?: string;
  queueItems: { sessionId: string; checkedAt: string }[];
  locked: number;
  silent: boolean;
  vars: Record<string, string | number | undefined>;
}

export function simulate(env: SimEnv, scenarioId: string, online: boolean, deviceIn: DeviceState, opts: { silent?: boolean } = {}): SimulationResult {
  const scenario = env.stage.scenarios.find((s) => s.id === scenarioId);
  const device = cloneDevice(deviceIn);
  // lab roles < stage class names < scenario class names
  const nodeLabels = Object.fromEntries(ALL_NODES.map((n) => [n, loc(scenario?.nodeLabels?.[n] ?? env.stage.nodeLabels?.[n] ?? env.lab.nodeLabels[n], env.locale)])) as Record<NodeId, string>;
  const trace: Trace = { stageId: env.stage.id, nodes: env.stage.nodes, nodeLabels, hops: [] };
  const ctx: Ctx = {
    online, device, conds: new Set([online ? 'online' : 'offline']), inputs: { now: env.now, ...(scenario?.inputs ?? {}) },
    hops: trace.hops, packets: [], console: [], queueItems: [], locked: 0, silent: !!opts.silent, vars: {},
  };
  if (!scenario) {
    trace.stoppedAt = { node: env.stage.nodes[0], reason: env.t('sim.noScenario', { id: scenarioId }) };
    return { trace, packets: [], console: [{ kind: 'stop', text: trace.stoppedAt.reason }], device, complete: false, lockedHops: 0 };
  }

  // compile errors stop everything before the first frame
  const errors = env.project.diagnostics.filter((d) => d.severity === 'error');
  if (errors.length) {
    for (const d of errors.slice(0, 6)) {
      for (const l of d.compilerText ?? [`${d.file}:${d.line}:${d.col}: Error: ${d.message}`]) ctx.console.push({ kind: 'error', text: l, file: d.file, line: d.line });
    }
    const reason = env.t('sim.compileFailed', { file: errors[0].file, line: errors[0].line, message: errors[0].message });
    trace.stoppedAt = { node: 'ui', reason };
    ctx.console.push({ kind: 'stop', text: reason });
    return { trace, packets: [], console: ctx.console, device, complete: false, lockedHops: 0 };
  }

  // silent setup (e.g. log in before loading sessions)
  for (const entry of scenario.setup ?? []) {
    if (device.history.includes(entry)) continue;
    const [s, mode] = entry.split('@');
    const r = simulate(env, s, mode !== 'offline', device, { silent: true });
    Object.assign(device, r.device);
    if (r.complete && !device.history.includes(entry)) device.history.push(entry);
    if (!opts.silent) ctx.console.push({ kind: 'info', text: env.t(r.complete ? 'sim.setupDone' : 'sim.setupFailed', { scenario: loc(env.stage.scenarios.find((x) => x.id === s)?.title, env.locale) + (mode === 'offline' ? ' (offline)' : '') }) });
  }
  ctx.device = device;

  runHops(env, scenario.hops, ctx);

  if (!ctx.stopped && ctx.pendingError) ctx.stopped = ctx.pendingError;
  if (!ctx.stopped) {
    for (const ex of scenario.expect ?? []) {
      if (stepIdx(env, ex.step) > env.stepIndex) continue;
      if (ex.when && !ex.when.every((c) => (c === 'online' ? online : c === 'offline' ? !online : ctx.conds.has(c)))) continue;
      if (ex.conds.every((c) => ctx.conds.has(c))) continue;
      const reason = loc(ex.reason, env.locale) || env.t('sim.expectFailed', { conds: ex.conds.join(', '), error: ctx.lastError ?? '-' });
      ctx.stopped = { node: ctx.hops[ctx.hops.length - 1]?.to ?? env.stage.nodes[0], reason: fill(reason, { error: ctx.lastError ?? '-' }) };
      break;
    }
  }
  if (ctx.stopped) {
    trace.stoppedAt = ctx.stopped;
    ctx.console.push({ kind: 'stop', text: env.t('sim.stopped', { node: nodeLabels[ctx.stopped.node], reason: ctx.stopped.reason }) });
  } else {
    if (!device.history.includes(scenario.id)) device.history.push(scenario.id);
    if (ctx.locked) ctx.console.push({ kind: 'note', text: env.t('sim.lockedHops', { count: ctx.locked }) });
    else ctx.console.push({ kind: 'ok', text: env.t('sim.complete') });
  }
  return { trace, packets: ctx.packets, console: ctx.console, device: ctx.device, complete: !ctx.stopped, lockedHops: ctx.locked };
}

function stepIdx(env: SimEnv, stepId: string) {
  const i = env.stage.steps.findIndex((s) => s.id === stepId);
  return i < 0 ? Infinity : i;
}

function runHops(env: SimEnv, hops: HopSpec[], ctx: Ctx) {
  for (const spec of hops) {
    if (ctx.stopped) return;
    if (stepIdx(env, spec.step) > env.stepIndex) { ctx.locked++; continue; }
    if (spec.when && !spec.when.every((c) => ctx.conds.has(c))) continue;
    // An uncaught exception is in flight: code past the throw never runs, only error-handling hops do.
    if (ctx.pendingError && !spec.when?.some((c) => c === 'error' || c === 'offline' || c === 'miss')) continue;
    const label = fill(loc(spec.label, env.locale), { ...ctx.inputs, ...ctx.vars });

    // gates
    let gateFail: CheckResult | undefined;
    for (const g of spec.gate ?? []) {
      const r = env.check(g);
      if (r.status !== 'pass') { gateFail = r; break; }
    }
    if (gateFail) {
      ctx.hops.push({ from: spec.from, to: spec.to, kind: spec.kind === 'request' ? 'request' : spec.kind, status: 'fail', label });
      const reason = gateFail.status === 'unverified' ? env.t('sim.notVerified', { why: gateFail.message ?? '' }) : gateFail.message ?? gateFail.label;
      ctx.stopped = { node: spec.from, reason };
      ctx.console.push({ kind: 'error', text: reason, file: gateFail.file, line: gateFail.line });
      return;
    }

    const a = spec.action;
    if (!a) {
      pushHop(env, ctx, spec, label, spec.fails ? 'fail' : 'ok');
      if (spec.when?.some((c) => c === 'error' || c === 'offline')) ctx.pendingError = undefined;
      continue;
    }
    switch (a.type) {
      case 'http': doHttp(env, ctx, spec, label, a.ref, a.expect); break;
      case 'storage': doStorage(env, ctx, spec, label, a); break;
      case 'emit': {
        pushHop(env, ctx, spec, label, spec.fails ? 'fail' : 'ok');
        const at = locate(env.project, a.ref);
        if (!('error' in at) && at.cls) {
          const h = blocHandler(at.cls, a.event);
          const emits = h ? emitsOf(h.calls) : [];
          const normal = emits.filter((e) => !e.inCatch);
          const pick = a.state ? emits.filter((e) => e.state === a.state).slice(0, 1) : a.phase === 'start' ? normal.slice(0, 1) : a.phase === 'success' ? normal.slice(1) : emits.filter((e) => e.inCatch);
          for (const e of pick) ctx.console.push({ kind: 'state', text: `${at.cls.name} emit ${e.state}${stateArgs(e.state, ctx)}`, file: at.file.path, line: e.line });
        }
        if (spec.when?.some((c) => c === 'error' || c === 'offline' || c === 'miss')) ctx.pendingError = undefined;
        break;
      }
      case 'forEachQueued': {
        const items = [...ctx.queueItems];
        for (const it of items) {
          const saved = ctx.inputs;
          ctx.inputs = { ...ctx.inputs, sessionId: it.sessionId, id: it.sessionId, checkedAt: it.checkedAt };
          runHops(env, a.hops, ctx);
          ctx.inputs = saved;
          if (ctx.stopped) return;
        }
        break;
      }
    }
  }
}

function stateArgs(state: string, ctx: Ctx): string {
  const user = (ctx.lastResponse?.body as { user?: { name?: string } })?.user?.name;
  if (/Success|Authenticated/.test(state) && user) return `(user: ${user})`;
  if (/Loaded/.test(state)) {
    const b = ctx.lastResponse?.body;
    const n = Array.isArray(b) ? b.length : ctx.vars.count;
    return n != null ? `(${n} sessions)` : '()';
  }
  if (/Failure|Error/.test(state) && ctx.lastError) return `('${ctx.lastError.slice(0, 70)}${ctx.lastError.length > 70 ? '…' : ''}')`;
  return '()';
}

function pushHop(env: SimEnv, ctx: Ctx, spec: HopSpec, label: string, status: 'ok' | 'fail', packetId?: string, kind?: Hop['kind']) {
  ctx.hops.push({ from: spec.from, to: spec.to, kind: kind ?? (spec.kind === 'request' ? 'request' : spec.kind), status, label, ...(packetId ? { packetId } : {}) });
  for (const c of spec.console ?? []) ctx.console.push({ kind: 'info', text: fill(loc(c, env.locale), { ...ctx.inputs, ...ctx.vars }) });
  if (spec.ref) printsOf(env, ctx, spec.ref);
}

function printsOf(env: SimEnv, ctx: Ctx, ref: { file: string; class: string; method: string }) {
  const at = locate(env.project, ref);
  if ('error' in at) return;
  const failing = ctx.conds.has('error');
  for (const c of at.method.calls) {
    if (!['print', 'debugPrint', 'log'].includes(c.name) || c.receiver) continue;
    if (c.inCatch !== failing) continue;
    const a = c.args[0];
    let text = a ? evalNodes(a.nodes, { project: env.project, file: at.file, cls: at.cls, method: at.method, inputs: ctx.inputs }) : '';
    if (text === UNKNOWN || typeof text !== 'string') text = (a?.text ?? '').replace(/^['"]|['"]$/g, '').replace(/\$\{?([\w.]+)\}?/g, '…');
    ctx.console.push({ kind: 'print', text: String(text), file: at.file.path, line: c.line });
  }
}

function doHttp(env: SimEnv, ctx: Ctx, spec: HopSpec, label: string, ref: { file: string; class: string; method: string }, expect: number) {
  const at = locate(env.project, ref);
  if ('error' in at) return stop(env, ctx, spec, label, env.t('sim.missingCode', { what: at.error }));
  const built = buildRequest(env.project, at, ctx.inputs, ctx.device, env.now);
  if ('error' in built) return stop(env, ctx, spec, label, env.t('sim.noHttpCall', { what: built.error }), at);
  if (built.compileError) return stop(env, ctx, spec, label, `${at.file.path}:${built.call.line}: ${built.compileError}`, at);
  if (built.unverified) return stop(env, ctx, spec, label, env.t('sim.notVerified', { why: built.unverified }), at);
  const server = new MockServer(env.server, ctx.device);
  const res = server.handle(built.request, ctx.online);
  const id = `p${ctx.packets.length + 1}`;
  const packet: Packet = {
    id, client: built.client, method: built.request.method, url: built.request.url, requestHeaders: built.request.headers, requestBody: built.request.body, bodyKind: built.request.bodyKind,
    timeMs: res.latency, timeout: built.timeout, source: { file: at.file.path, line: built.call.line },
  };
  ctx.packets.push(packet);
  const pathOnly = safePath(built.request.url);
  ctx.vars = { ...ctx.vars, method: built.request.method, url: built.request.url, path: pathOnly };
  const reqLabel = `${built.request.method} ${pathOnly}`;
  if (res.networkError) {
    packet.error = built.client === 'dio'
      ? `DioException [connection error]: The connection errored: ${res.networkError} This indicates an error which most likely cannot be solved by the library.`
      : `ClientException with SocketException: ${res.networkError}, uri=${built.request.url}`;
    ctx.hops.push({ from: spec.from, to: spec.to, kind: 'request', status: 'fail', label: `${reqLabel} ✕ ${ctx.online ? 'error' : 'offline'}`, packetId: id });
    ctx.console.push({ kind: 'http', text: `→ ${built.request.method} ${built.request.url}`, file: at.file.path, line: built.call.line });
    ctx.console.push({ kind: 'error', text: packet.error });
    return httpFailed(env, ctx, spec, caughtAndRethrown(env, ctx, at, built, 'null') ?? packet.error, at);
  }
  packet.status = res.status;
  packet.statusText = STATUS_TEXT[res.status] ?? '';
  packet.responseHeaders = res.headers;
  packet.responseBody = res.body;
  ctx.lastResponse = res;
  const userName = (res.body as { user?: { name?: string } } | null)?.user?.name;
  if (userName) ctx.vars.user = userName;
  if (Array.isArray(res.body)) ctx.vars.count = res.body.length;
  ctx.hops.push({ from: spec.from, to: spec.to, kind: 'request', status: 'ok', label: reqLabel, packetId: id });
  ctx.console.push({ kind: 'http', text: `→ ${built.request.method} ${built.request.url}`, file: at.file.path, line: built.call.line });
  const okStatus = res.status >= 200 && res.status < 300;
  ctx.hops.push({ from: spec.to, to: spec.from, kind: 'response', status: res.status === expect ? 'ok' : 'fail', label: `${res.status} ${packet.statusText}`, packetId: id });
  ctx.console.push({ kind: res.status === expect ? 'http' : 'error', text: `← ${res.status} ${packet.statusText} (${res.latency} ms) ${JSON.stringify(res.body).slice(0, 120)}` });

  if (!okStatus) {
    if (built.client === 'dio') {
      packet.error = `DioException [bad response]: This exception was thrown because the response has a status code of ${res.status} and RequestOptions.validateStatus was configured to throw for this status code.`;
      ctx.console.push({ kind: 'error', text: packet.error });
      return httpFailed(env, ctx, spec, caughtAndRethrown(env, ctx, at, built, String(res.status)) ?? packet.error, at);
    }
    if (at.method.statusGuard) {
      const msg = (throwMessage(at) ?? `Exception: request failed (${res.status})`).replace(/\$\{?[\w.]*statusCode\}?/g, String(res.status));
      ctx.console.push({ kind: 'error', text: msg });
      return httpFailed(env, ctx, spec, msg, at);
    }
    // http does not throw on 4xx/5xx: the code goes on decoding an error body
    ctx.console.push({ kind: 'note', text: env.t('sim.httpNoThrow', { status: res.status }) });
  }
  const decodeError = checkDecoding(env, built, at, res);
  if (decodeError) {
    ctx.console.push({ kind: 'error', text: decodeError.text, file: decodeError.file, line: decodeError.line });
    ctx.lastError = decodeError.text;
    ctx.stopped = { node: spec.from, reason: decodeError.text };
    return;
  }
  if (!okStatus) {
    // decoding "worked" on an error body: the app continues with wrong data; treat as an error state
    return httpFailed(env, ctx, spec, `Unexpected ${res.status} response was treated as success`, at);
  }
  ctx.conds.add('ok');
  ctx.conds.delete('error');
  void label;
}

function safePath(url: string): string {
  try { return new URL(url).pathname; } catch { return url; }
}

function throwMessage(at: Located): string | undefined {
  const t = at.method.calls.find((c) => c.name === 'Exception' || /Exception$/.test(c.name));
  const lit = t?.args[0]?.text;
  return lit ? `Exception: ${lit.replace(/^['"]|['"]$/g, '')}` : undefined;
}

/**
 * `try { await _dio.post(...) } on DioException catch (e) { throw Exception('Login failed (${e.response?.statusCode})'); }`:
 * the service turns the DioException into its own exception. Returns the text the caller then sees, or undefined
 * when the method does not catch it (the DioException travels up as is).
 */
function caughtAndRethrown(env: SimEnv, ctx: Ctx, at: Located, built: BuiltRequest, status: string): string | undefined {
  if (built.client !== 'dio') return undefined;
  const t = at.method.tries.find((x) => x.tryCalls.some((c) => c.node.id === built.call.node.id) && (x.catches.includes('DioException') || x.catches.includes('*')));
  if (!t) return undefined;
  const thrown = t.catchCalls.find((c) => /Exception$/.test(c.name) && c.name !== 'DioException');
  const lit = thrown?.args[0]?.text;
  if (!thrown) return undefined;
  const text = lit ? lit.replace(/^['"]|['"]$/g, '').replace(/\$\{[^}]*statusCode[^}]*\}/g, status).replace(/\$\{[^}]*\}|\$\w+/g, '…') : '';
  const msg = `${thrown.name === 'Exception' ? 'Exception' : thrown.name}: ${text}`;
  ctx.console.push({ kind: 'error', text: `${at.cls?.name ?? ''}.${at.method.name}() caught the DioException and threw ${msg}`, file: at.file.path, line: thrown.line });
  void env;
  return msg;
}

function httpFailed(env: SimEnv, ctx: Ctx, spec: HopSpec, error: string, at: Located) {
  ctx.lastError = error;
  ctx.conds.add('error');
  ctx.conds.delete('ok');
  ctx.pendingError = { node: spec.from, reason: env.t('sim.unhandled', { error: error.slice(0, 160), file: at.file.path }) };
}

function stop(env: SimEnv, ctx: Ctx, spec: HopSpec, label: string, reason: string, at?: Located) {
  ctx.hops.push({ from: spec.from, to: spec.to, kind: spec.kind === 'request' || spec.action?.type === 'http' ? 'request' : spec.kind, status: 'fail', label });
  ctx.stopped = { node: spec.from, reason };
  ctx.console.push({ kind: 'error', text: reason, file: at?.file.path, line: at?.method.line });
}

/** Predict what decoding the response does with the keys the student's code reads. */
function checkDecoding(env: SimEnv, built: BuiltRequest, at: Located, res: HttpResponse): { text: string; file: string; line: number } | undefined {
  const body = res.body;
  const m = at.method;
  // dio already decodes JSON: jsonDecode(response.data) fails at runtime
  if (built.client === 'dio') {
    const jd = m.calls.find((c) => (c.name === 'jsonDecode' || c.callee === 'json.decode') && /\.data$/.test(c.args[0]?.text ?? ''));
    if (jd && body && typeof body === 'object') {
      const t = Array.isArray(body) ? 'List<dynamic>' : '_Map<String, dynamic>';
      return { text: `TypeError: type '${t}' is not a subtype of type 'String'. dio already decoded the JSON: use response.data directly.`, file: at.file.path, line: jd.line };
    }
  } else {
    const resVar = m.locals.find((l) => l.init?.some((n) => n.text.includes(built.call.callee)))?.name;
    if (resVar && new RegExp(`\\b${resVar}\\.data\\b`).test(m.body?.text ?? '')) {
      return { text: `The getter 'data' isn't defined for the type 'Response'. With package:http, use jsonDecode(${resVar}.body).`, file: at.file.path, line: built.call.line };
    }
  }
  // top-level keys read from the decoded body, e.g. data['token']
  const decodedVars = new Set(m.locals.filter((l) => /jsonDecode|json\.decode|\.data\b/.test(l.init?.map((n) => n.text).join('') ?? '')).map((l) => l.name));
  for (const r of m.indexReads) {
    const target = r.target.replace(/\s/g, '');
    if (!(decodedVars.has(target) || /\.data$/.test(target))) continue;
    if (Array.isArray(body) || !body || typeof body !== 'object') {
      return { text: `TypeError: type '${Array.isArray(body) ? 'List<dynamic>' : 'Null'}' is not a subtype of type 'Map<String, dynamic>' (reading ['${r.key}'])`, file: at.file.path, line: r.line };
    }
    if (!(r.key in (body as object)) && !r.nullableCast) {
      return { text: `TypeError: type 'Null' is not a subtype of type '${r.cast ?? 'String'}'. The response has no "${r.key}" key (keys: ${Object.keys(body as object).join(', ')}).`, file: at.file.path, line: r.line };
    }
  }
  // model.fromJson keys
  for (const mr of modelReads(env.project, at)) {
    const keyM = /\[\s*['"](\w+)['"]\s*\]/.exec(mr.arg);
    let obj: unknown = body;
    if (keyM) obj = body && typeof body === 'object' && !Array.isArray(body) ? (body as Record<string, unknown>)[keyM[1]] : undefined;
    else if (Array.isArray(body)) obj = body[0];
    if (obj === undefined && Array.isArray(body) && body.length === 0) continue;
    if (obj == null || typeof obj !== 'object') {
      return { text: `TypeError: type 'Null' is not a subtype of type 'Map<String, dynamic>' in ${mr.model}.fromJson(${mr.arg})`, file: at.file.path, line: at.method.line };
    }
    const missing = mr.keys.find((k) => !(k.key in (obj as object)) && !k.nullable);
    if (missing) {
      return { text: `TypeError: type 'Null' is not a subtype of type 'String' in ${mr.model}.fromJson: the JSON has no "${missing.key}" key (keys: ${Object.keys(obj as object).join(', ')}).`, file: missing.file, line: missing.line };
    }
  }
  return undefined;
}

function doStorage(env: SimEnv, ctx: Ctx, spec: HopSpec, label: string, a: Extract<NonNullable<HopSpec['action']>, { type: 'storage' }>) {
  const at = locate(env.project, a.ref);
  if ('error' in at) return stop(env, ctx, spec, label, env.t('sim.missingCode', { what: at.error }));
  const op = a.op === 'enqueue' ? 'write' : a.op === 'drain' ? 'read' : a.op;
  let sc = findStorageCall(env.project, at, op, a.store);
  if ('error' in sc && a.op === 'clear') sc = findStorageCall(env.project, at, 'write', a.store);
  if ('error' in sc) {
    const other = findStorageCall(env.project, at, op);
    const why = 'key' in other ? env.t('sim.wrongStore', { expected: a.store, actual: other.store }) : sc.error;
    return stop(env, ctx, spec, label, env.t('sim.storageMissing', { what: why }), at);
  }
  if (sc.key === '<?>') return stop(env, ctx, spec, label, env.t('sim.notVerified', { why: 'storage key is not a constant string' }), at);
  const store = sc.store === 'secure' ? ctx.device.secure : ctx.device.prefs;
  ctx.vars = { ...ctx.vars, key: sc.key };
  const api = sc.store === 'secure' ? `storage.${sc.call.name}(key: '${sc.key}')` : `prefs.${sc.call.name}('${sc.key}')`;
  switch (a.op) {
    case 'write': {
      const v = valueFor(a.value, ctx);
      if (v === undefined) { ctx.hops.push({ from: spec.from, to: spec.to, kind: 'write', status: 'fail', label }); ctx.pendingError ??= { node: spec.from, reason: env.t('sim.nothingToWrite') }; return; }
      store[sc.key] = v;
      break;
    }
    case 'read': {
      const v = store[sc.key];
      ctx.conds.delete('hit'); ctx.conds.delete('miss');
      ctx.conds.add(v != null ? 'hit' : 'miss');
      if (v != null) { try { const j = JSON.parse(v); if (Array.isArray(j)) ctx.vars.count = j.length; } catch { /* plain */ } }
      break;
    }
    case 'enqueue': {
      const q = readQueue(ctx.device, sc.key);
      q.push({ sessionId: ctx.inputs.sessionId ?? ctx.inputs.id ?? '?', checkedAt: ctx.inputs.checkedAt ?? ctx.inputs.now });
      store[sc.key] = JSON.stringify(q);
      ctx.vars.count = q.length;
      ctx.conds.add('queued');
      break;
    }
    case 'drain': {
      ctx.queueItems = readQueue(ctx.device, sc.key);
      ctx.vars.count = ctx.queueItems.length;
      ctx.conds.delete('queued'); ctx.conds.delete('empty');
      ctx.conds.add(ctx.queueItems.length ? 'queued' : 'empty');
      break;
    }
    case 'clear':
      delete store[sc.key];
      ctx.vars.count = 0;
      break;
  }
  const lbl = fill(loc(spec.label, env.locale), { ...ctx.inputs, ...ctx.vars });
  pushHop(env, ctx, spec, lbl, 'ok', undefined, a.op === 'read' || a.op === 'drain' ? 'read' : 'write');
  ctx.console.push({ kind: 'storage', text: `${api}${a.op === 'read' || a.op === 'drain' ? ` → ${preview(store[sc.key])}` : a.op === 'clear' ? '' : ` ← ${preview(store[sc.key])}`}`, file: sc.file.path, line: sc.line });
  if (spec.when?.some((c) => c === 'error' || c === 'offline')) ctx.pendingError = undefined;
}

function preview(v: string | undefined) {
  if (v == null) return 'null';
  return v.length > 60 ? JSON.stringify(v.slice(0, 57) + '…') : JSON.stringify(v);
}

function valueFor(spec: string | undefined, ctx: Ctx): string | undefined {
  if (!spec) return 'value';
  if (spec.startsWith('response')) {
    const body = ctx.lastResponse?.body;
    const path = spec.slice('response'.length).replace(/^\./, '');
    const v = path ? path.split('.').reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), body) : body;
    if (v == null) return undefined;
    return typeof v === 'string' ? v : JSON.stringify(v);
  }
  if (spec.startsWith('input.')) return ctx.inputs[spec.slice(6)];
  return spec;
}

export type { Scenario };
