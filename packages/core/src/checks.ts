import type { CheckDefinition, Locale, StageDefinition } from './lab-schema';
import { loc, fill } from './i18n';
import type { Project, MemberContext } from './project';
import { resolveReceiverType, constructorDeps, callsIn } from './project';
import { baseType, type CallFact, type FileFacts, type MethodFact } from './facts';
import { evalNodes, type EvalScope } from './eval';
import { findStorageCall, locate, findDioConfig } from './request';
import type { DeviceState } from './device';
import { analyseLambda } from './facts';

export type CheckStatus = 'pass' | 'fail' | 'unverified';

export interface CheckResult {
  id: string;
  status: CheckStatus;
  /** Localized label of what was checked. */
  label: string;
  /** Localized failure (or unverified) message, with placeholders filled. */
  message?: string;
  file?: string;
  line?: number;
}

export interface CheckEnv {
  project: Project;
  stage: StageDefinition;
  locale: Locale;
  serverBaseUrl: string;
  sample(path: string): unknown;
  /** Runs a scenario on a fresh device; used by `scenario` checks. */
  runScenario(id: string, online: boolean): { complete: boolean; reason?: string };
  /** Localized UI strings (for generic messages). */
  t(key: string, vars?: Record<string, string | number | undefined>): string;
}

interface Outcome { ok: boolean | 'unverified'; vars?: Record<string, string | number | undefined>; file?: string; line?: number; why?: string }

export function runCheck(check: CheckDefinition, env: CheckEnv): CheckResult {
  const label = loc(check.label, env.locale) || describe(check);
  let out: Outcome;
  // a file with syntax/compile errors cannot be judged
  const files = filesOf(check);
  const broken = files.find((f) => env.project.fileHasErrors(f));
  if (broken) {
    const err = env.project.diagnostics.find((d) => d.file === broken && d.severity === 'error');
    return { id: check.id, status: 'unverified', label, message: env.t('check.brokenFile', { file: broken, line: err?.line ?? 1, error: err?.message ?? '' }), file: broken, line: firstErrorLine(env.project, broken) };
  }
  try {
    out = evaluate(check, env);
  } catch (e) {
    out = { ok: 'unverified', why: String((e as Error).message ?? e) };
  }
  if (out.ok === true) return { id: check.id, status: 'pass', label, file: out.file, line: out.line };
  if (out.ok === 'unverified') {
    return { id: check.id, status: 'unverified', label, message: env.t('check.unverified', { why: out.why ?? '' }), file: out.file, line: out.line };
  }
  const msg = fill(loc(check.message, env.locale), out.vars ?? {});
  return { id: check.id, status: 'fail', label, message: msg, file: out.file ?? files[0], line: out.line ?? 1 };
}

function firstErrorLine(p: Project, file: string) {
  return p.diagnostics.find((d) => d.file === file && d.severity === 'error')?.line ?? 1;
}

function filesOf(c: CheckDefinition): string[] {
  const out: string[] = [];
  if ('file' in c && typeof c.file === 'string') out.push(c.file);
  if (c.type === 'storageKeysMatch') out.push(c.write.file, c.read.file);
  return out;
}

export function describe(c: CheckDefinition): string {
  switch (c.type) {
    case 'packageInstalled': return `${c.package} is in pubspec.yaml`;
    case 'imports': return `${short(c.file)} ${c.not ? 'does not import' : 'imports'} ${c.uri}`;
    case 'importsNone': return `${c.files} imports none of ${c.patterns.join(', ')}`;
    case 'class': return `${c.not ? 'no ' : ''}class ${c.class}${c.extends ? ' extends ' + c.extends : ''}${c.implements ? ' implements ' + c.implements : ''}`;
    case 'method': return `${c.class}.${c.method}()${c.returns ? ' returns ' + c.returns : ''}`;
    case 'fields': return `${c.class} has ${c.fields.join(', ')}`;
    case 'calls': return `${c.class ? c.class + (c.method ? '.' + c.method + '()' : '') : short(c.file)} ${c.not ? 'does not call' : 'calls'} ${c.callee.receiverType ? c.callee.receiverType + '.' : c.callee.receiver ? c.callee.receiver + '.' : ''}${c.callee.name}()`;
    case 'dependsOn': return `${c.class} ${c.not ? 'does not depend' : 'depends'} on ${c.on}`;
    case 'catches': return `${c.class}.${c.method}() catches ${c.exception ?? 'errors'}`;
    case 'guardsStatus': return `${c.class}.${c.method}() throws when statusCode is not OK`;
    case 'emits': return `${c.class} on ${c.event}: ${c.states.join(' → ')}${c.onError ? ' / ' + c.onError : ''}`;
    case 'registered': return `get_it registers ${c.service}${c.impl ? ' as ' + c.impl : ''}`;
    case 'diComplete': return `every get_it dependency is registered`;
    case 'jsonKeys': return `${c.class}.fromJson reads keys the server sends`;
    case 'namedArg': return `${c.call}(${c.arg}: ${c.equals})`;
    case 'storageKeysMatch': return `${c.write.class}.${c.write.method} and ${c.read.class}.${c.read.method} use the same key`;
    case 'jobs': return `${c.class} has ${c.expect} jobs`;
    case 'dioHeader': return `dio requests carry ${c.header}: ${c.equals}`;
    case 'scenario': return `scenario ${c.scenario} (${c.online ? 'online' : 'offline'}) completes`;
  }
}

const short = (p: string) => p.split('/').pop() ?? p;

function evaluate(c: CheckDefinition, env: CheckEnv): Outcome {
  const p = env.project;
  const file = 'file' in c && typeof c.file === 'string' ? p.files.get(c.file) : undefined;
  const needFile = (): FileFacts => {
    if (!file) throw new Error(`file ${'file' in c ? c.file : ''} is not part of this stage`);
    return file;
  };
  switch (c.type) {
    case 'packageInstalled':
      return { ok: p.installed.has(c.package), file: 'pubspec.yaml', line: 1, vars: { package: c.package } };

    case 'imports': {
      const f = needFile();
      const target = p.resolveUri(f.path, c.uri) ?? c.uri;
      const hit = f.imports.find((i) => (c.uri.endsWith('/') ? i.uri.startsWith(c.uri) : (p.resolveUri(f.path, i.uri) ?? i.uri) === target));
      if (c.not) return { ok: !hit, line: hit?.line, vars: { uri: c.uri } };
      return { ok: !!hit, line: hit?.line ?? 1, vars: { uri: c.uri } };
    }

    case 'importsNone': {
      const re = globToRe(c.files);
      for (const f of p.files.values()) {
        if (!re.test(f.path)) continue;
        for (const i of f.imports) {
          const resolved = p.resolveUri(f.path, i.uri);
          const bad = c.patterns.find((pat) => i.uri.startsWith(pat) || (resolved && resolved.includes(pat)));
          if (bad) return { ok: false, file: f.path, line: i.line, vars: { file: f.path, import: i.uri, pattern: bad } };
        }
      }
      return { ok: true };
    }

    case 'class': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (c.not) return { ok: !cls, line: cls?.line, vars: { class: c.class } };
      if (!cls) return { ok: false, line: 1, vars: { class: c.class, problem: 'missing' } };
      if (c.extends && cls.extends !== c.extends) return { ok: false, line: cls.line, vars: { class: c.class, actual: cls.extends ?? '-' } };
      if (c.implements && !cls.implements.includes(c.implements)) return { ok: false, line: cls.line, vars: { class: c.class, actual: cls.implements.join(', ') || '-' } };
      if (c.abstract != null && cls.isAbstract !== c.abstract) return { ok: false, line: cls.line, vars: { class: c.class } };
      return { ok: true, line: cls.line };
    }

    case 'method': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (!cls) return { ok: false, line: 1, vars: { class: c.class, method: c.method } };
      const m = [...cls.methods, ...cls.constructors].find((x) => x.name === c.method && (!c.kind || x.kind === c.kind));
      if (!m) return { ok: false, line: cls.line, vars: { class: c.class, method: c.method } };
      if (c.returns && norm(m.returnType) !== norm(c.returns)) return { ok: false, line: m.line, vars: { class: c.class, method: c.method, actual: m.returnType ?? 'dynamic' } };
      if (c.async != null && m.isAsync !== c.async) return { ok: false, line: m.line, vars: { class: c.class, method: c.method } };
      if (c.params) {
        const types = m.params.map((x) => norm(x.type));
        if (types.length !== c.params.length || c.params.some((t, i) => norm(t) !== types[i])) return { ok: false, line: m.line, vars: { class: c.class, method: c.method, actual: m.params.map((x) => `${x.type ?? 'dynamic'} ${x.name}`).join(', ') } };
      }
      return { ok: true, line: m.line };
    }

    case 'fields': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (!cls) return { ok: false, line: 1, vars: { class: c.class } };
      const missing = c.fields.filter((n) => !cls.fields.some((x) => x.name === n));
      return { ok: !missing.length, line: cls.line, vars: { class: c.class, missing: missing.join(', ') } };
    }

    case 'calls': {
      const f = needFile();
      const { calls, ctx } = callsIn(f, c.class, c.method);
      if (c.class && !ctx.length) {
        return { ok: c.not ? true : false, line: 1, vars: { class: c.class, method: c.method ?? '' } };
      }
      const matchCall = (call: CallFact) => {
        if (!c.callee.name.split('|').includes(call.name)) return false;
        if (c.callee.receiver && (call.receiver ?? '').replace(/^this\./, '') !== c.callee.receiver) return false;
        if (c.callee.receiverType) {
          const owner = ctx.find((x) => x.method && call.node.startIndex >= (x.method.body?.startIndex ?? Infinity) && call.node.endIndex <= (x.method.body?.endIndex ?? -1)) ?? ctx[0];
          const t = resolveReceiverType(p, owner ?? { file: f }, call);
          if (t !== c.callee.receiverType) return false;
        }
        if (c.arg && !call.args.some((a) => a.text.replace(/^const\s+/, '').startsWith(c.arg!) || a.text === `'${c.arg}'` || a.text === `"${c.arg}"`)) return false;
        return true;
      };
      const hit = calls.find(matchCall);
      const line = hit?.line ?? ctx[0]?.method?.line ?? 1;
      if (c.not) return { ok: !hit, line, vars: { class: c.class ?? '', method: c.method ?? '' } };
      return { ok: !!hit, line, vars: { class: c.class ?? '', method: c.method ?? '' } };
    }

    case 'dependsOn': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (!cls) return { ok: c.not ? true : false, line: 1, vars: { class: c.class, type: c.on } };
      const deps = constructorDeps(cls);
      const hit = deps.find((d) => d.type === c.on);
      const actual = deps.map((d) => d.type).join(', ') || '-';
      if (c.not) return { ok: !hit, line: hit?.line ?? cls.line, vars: { class: c.class, type: c.on, actual } };
      return { ok: !!hit, line: cls.constructors[0]?.line ?? cls.line, vars: { class: c.class, type: c.on, actual } };
    }

    case 'catches': {
      const f = needFile();
      const m = methodOf(f, c.class, c.method);
      if (!m) return { ok: false, line: 1, vars: { class: c.class, method: c.method } };
      const ok = m.tries.some((t) => t.tryCalls.length > 0 && (!c.exception || t.catches.includes(c.exception) || t.catches.includes('*')));
      return { ok, line: m.tries[0]?.line ?? m.line, vars: { class: c.class, method: c.method, exception: c.exception ?? '' } };
    }

    case 'guardsStatus': {
      const f = needFile();
      const m = methodOf(f, c.class, c.method);
      if (!m) return { ok: false, line: 1, vars: { class: c.class, method: c.method } };
      return { ok: m.statusGuard, line: m.line, vars: { class: c.class, method: c.method } };
    }

    case 'emits': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (!cls) return { ok: false, line: 1, vars: { class: c.class, event: c.event } };
      const h = blocHandler(cls, c.event);
      if (!h) return { ok: false, line: cls.line, vars: { class: c.class, event: c.event, problem: 'no handler' } };
      const emits = emitsOf(h.calls);
      const normal = emits.filter((e) => !e.inCatch).map((e) => e.state);
      let i = 0;
      for (const s of normal) if (s === c.states[i]) i++;
      if (i < c.states.length) return { ok: false, line: h.line, vars: { class: c.class, event: c.event, actual: normal.join(' → ') || '-', expected: c.states.join(' → ') } };
      if (c.onError && !emits.some((e) => e.inCatch && e.state === c.onError)) return { ok: false, line: h.line, vars: { class: c.class, event: c.event, actual: normal.join(' → '), expected: c.onError } };
      return { ok: true, line: h.line };
    }

    case 'registered': {
      const f = needFile();
      const regs = registrations(f);
      const hit = regs.find((r) => r.type === c.service && (!c.impl || r.impl === c.impl) && (!c.lifetime || r.lifetime === c.lifetime));
      const near = regs.find((r) => r.type === c.service || r.impl === c.service);
      return { ok: !!hit, line: hit?.line ?? near?.line ?? 1, vars: { type: c.service, impl: c.impl ?? '', actual: near ? `${near.lifetime}<${near.type ?? '?'}>(${near.impl ?? '?'})` : '-' } };
    }

    case 'diComplete': {
      const f = needFile();
      const regs = registrations(f);
      const have = new Set(regs.map((r) => r.type).filter(Boolean) as string[]);
      for (const r of regs) {
        const impl = r.impl ? p.classByName(r.impl) : undefined;
        if (!impl) continue;
        for (const d of constructorDeps(impl.cls)) {
          if (!p.classByName(d.type) && !KNOWN_EXTERNAL.has(d.type)) continue;
          if (!have.has(d.type)) {
            return { ok: false, line: r.line, vars: { type: r.impl!, dep: d.type, error: `Bad state: GetIt: Object/factory with type ${d.type} is not registered inside GetIt.` } };
          }
        }
      }
      return { ok: true };
    }

    case 'jsonKeys': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      const m = cls?.methods.find((x) => x.name === 'fromJson');
      if (!cls || !m) return { ok: false, line: cls?.line ?? 1, vars: { class: c.class, key: 'fromJson' } };
      const sample = env.sample(c.sample) as Record<string, unknown> | undefined;
      if (!sample) return { ok: 'unverified', why: `no sample at ${c.sample}` };
      const param = m.params[0]?.name ?? 'json';
      const reads = m.indexReads.filter((r) => r.target === param);
      if (!reads.length) return { ok: false, line: m.line, vars: { class: c.class, key: '(none)', keys: Object.keys(sample).join(', ') } };
      const bad = reads.find((r) => !(r.key in sample) && !r.nullableCast);
      if (bad) return { ok: false, line: bad.line, vars: { class: c.class, key: bad.key, keys: Object.keys(sample).join(', ') } };
      return { ok: true, line: m.line };
    }

    case 'namedArg': {
      const f = needFile();
      const call = f.calls.find((x) => x.name === c.call && x.args.some((a) => a.name === c.arg));
      if (!call) return { ok: false, line: 1, vars: { call: c.call, arg: c.arg, actual: '-' } };
      const a = call.args.find((x) => x.name === c.arg)!;
      const cls = f.classes.find((k) => call.line >= k.line && call.line <= k.endLine);
      const scope: EvalScope = { project: p, file: f, cls, inputs: {} };
      const v = evalNodes(a.nodes, scope);
      const expected = c.equals.replace('{server.baseUrl}', env.serverBaseUrl);
      if (typeof v !== 'string') return { ok: 'unverified', line: call.line, file: f.path, why: `${c.call}(${c.arg}: …) is not a constant string` };
      return { ok: v.replace(/\/$/, '') === expected.replace(/\/$/, ''), line: call.line, vars: { call: c.call, arg: c.arg, actual: v, expected } };
    }

    case 'storageKeysMatch': {
      const w = locate(p, c.write);
      const r = locate(p, c.read);
      if ('error' in w) return { ok: false, file: c.write.file, line: 1, vars: { problem: w.error } };
      if ('error' in r) return { ok: false, file: c.read.file, line: 1, vars: { problem: r.error } };
      const wc = findStorageCall(p, w, 'write');
      const rc = findStorageCallInInterceptorOrMethod(p, r);
      if ('error' in wc) return { ok: false, file: c.write.file, line: w.method.line, vars: { problem: wc.error } };
      if (!rc || 'error' in rc) return { ok: false, file: c.read.file, line: r.method.line, vars: { problem: rc && 'error' in rc ? rc.error : 'no read found' } };
      if (wc.key === '<?>' || rc.key === '<?>') return { ok: 'unverified', why: 'a storage key is not a constant string' };
      return { ok: wc.key === rc.key && wc.store === rc.store, file: rc.file.path, line: rc.line, vars: { writeKey: `${wc.store}:'${wc.key}'`, readKey: `${rc.store}:'${rc.key}'` } };
    }

    case 'jobs': {
      const f = needFile();
      const cls = f.classes.find((k) => k.name === c.class);
      if (!cls) return { ok: false, line: 1, vars: { class: c.class, jobs: '' } };
      const jobs = jobsOf(p, f, cls);
      return { ok: jobs.length >= c.expect, line: cls.line, vars: { class: c.class, jobs: jobs.join(', '), count: jobs.length } };
    }

    case 'dioHeader': {
      const anyKey = new Proxy({} as Record<string, string>, { get: (_t, k) => (typeof k === 'string' ? 'TOKEN' : undefined), has: () => true });
      const device = { prefs: anyKey, secure: anyKey, history: [], serverCheckIns: [] } as DeviceState;
      const cfg = findDioConfig(p, device, {}, '2026-12-11T09:00:00.000');
      if (cfg.unverified) return { ok: 'unverified', why: cfg.unverified };
      const v = cfg.interceptorHeaders[c.header] ?? cfg.headers[c.header];
      if (v === '<?>') return { ok: 'unverified', why: `the ${c.header} header value could not be evaluated` };
      return { ok: v === c.equals, vars: { header: c.header, actual: v ?? '(not set)', expected: c.equals } };
    }

    case 'scenario': {
      const r = env.runScenario(c.scenario, c.online);
      return { ok: r.complete, vars: { reason: r.reason ?? '' } };
    }
  }
}

const KNOWN_EXTERNAL = new Set(['Dio', 'SharedPreferences', 'FlutterSecureStorage', 'Client']);

function findStorageCallInInterceptorOrMethod(p: Project, at: ReturnType<typeof locate> & object) {
  if ('error' in at) return undefined;
  const direct = findStorageCall(p, at, 'read');
  if ('key' in direct) return direct;
  // the read may live inside a lambda in this method (InterceptorsWrapper onRequest)
  for (const call of at.method.calls) {
    if (call.name !== 'InterceptorsWrapper') continue;
    const a = call.args.find((x) => x.name === 'onRequest');
    const fn = a?.nodes.find((n) => n.type === 'function_expression');
    if (!fn) continue;
    const lam = analyseLambda(fn);
    const r = findStorageCall(p, { file: at.file, cls: at.cls, method: lam }, 'read');
    if ('key' in r) return r;
  }
  return direct;
}

export function jobsOf(p: Project, f: FileFacts, cls: { fields: { type?: string }[]; constructors: MethodFact[]; methods: MethodFact[]; name: string; line: number; endLine: number; isAbstract: boolean; modifiers: string[]; implements: string[]; mixins: string[] }): string[] {
  const types = new Set<string>();
  for (const x of cls.fields) { const t = baseType(x.type); if (t) types.add(t); }
  const ctx: MemberContext = { file: f, cls: cls as never };
  const calls = [...cls.constructors, ...cls.methods].flatMap((m) => m.calls.map((c) => ({ c, m })));
  for (const { c, m } of calls) { const t = resolveReceiverType(p, { ...ctx, method: m }, c); if (t) types.add(t); }
  const jobs: string[] = [];
  if (types.has('Dio') || types.has('Client') || types.has('package:http')) jobs.push('network');
  if (types.has('SharedPreferences') || types.has('FlutterSecureStorage')) jobs.push('storage');
  return jobs;
}

function methodOf(f: FileFacts, cls: string, method: string): MethodFact | undefined {
  const k = f.classes.find((x) => x.name === cls);
  return k ? [...k.methods, ...k.constructors].find((m) => m.name === method) : undefined;
}

export interface Registration { type?: string; impl?: string; lifetime: string; line: number }

/** get_it registrations in a file: `sl.registerLazySingleton<T>(() => Impl(...))` etc. */
export function registrations(f: FileFacts): Registration[] {
  const out: Registration[] = [];
  const fns = [...f.functions, ...f.classes.flatMap((c) => c.methods)];
  for (const c of f.calls) {
    const m = /^register(Singleton|LazySingleton|Factory)(Async)?$/.exec(c.name);
    if (!m) continue;
    const lifetime = m[1][0].toLowerCase() + m[1].slice(1);
    const arg = c.args.find((a) => !a.name);
    let impl: string | undefined;
    const fn = arg?.nodes.find((n) => n.type === 'function_expression');
    if (fn) {
      const lam = analyseLambda(fn);
      const ctor = lam.calls.find((x) => x.isConstructor);
      impl = ctor?.name;
      if (!impl) {
        const t = /=>\s*(?:await\s+)?([A-Z]\w*)\./.exec(fn.text);
        impl = t?.[1];
      }
    } else if (arg) {
      const t = arg.nodes.map((n) => n.text).join('');
      const ctor = /^(?:const\s+)?([A-Z]\w*)\s*\(/.exec(t);
      if (ctor) impl = ctor[1];
      else {
        const owner = fns.find((x) => x.body && c.node.startIndex >= x.body.startIndex && c.node.endIndex <= x.body.endIndex);
        const local = owner?.locals.find((l) => l.name === t);
        const init = local?.init?.map((n) => n.text).join('') ?? '';
        impl = baseType(local?.type) ?? /^(?:await\s+)?([A-Z]\w*)/.exec(init)?.[1];
      }
    }
    out.push({ type: c.typeArgs[0] ? baseType(c.typeArgs[0]) : impl, impl, lifetime, line: c.line });
  }
  return out;
}

/** The handler of `on<Event>(...)` in a bloc: its calls and line. */
export function blocHandler(cls: { constructors: MethodFact[]; methods: MethodFact[] }, event: string): { calls: CallFact[]; line: number; method?: MethodFact } | undefined {
  for (const ctor of cls.constructors) {
    const on = ctor.calls.find((c) => c.name === 'on' && c.typeArgs[0] === event);
    if (!on) continue;
    const a = on.args[0];
    if (!a) return undefined;
    const fn = a.nodes.find((n) => n.type === 'function_expression');
    if (fn) {
      const lam = analyseLambda(fn);
      return { calls: lam.calls, line: on.line, method: lam };
    }
    const name = a.text.trim();
    const m = cls.methods.find((x) => x.name === name);
    return m ? { calls: m.calls, line: m.line, method: m } : undefined;
  }
  return undefined;
}

export function emitsOf(calls: CallFact[]): { state: string; inCatch: boolean; line: number }[] {
  return calls.filter((c) => c.name === 'emit' && !c.receiver).map((c) => {
    const a = c.args[0];
    const state = a ? /^(?:const\s+)?([A-Z]\w*)/.exec(a.text)?.[1] ?? a.text : '?';
    return { state, inCatch: c.inCatch, line: c.line };
  });
}

const norm = (t?: string) => (t ?? '').replace(/\s+/g, '');

function globToRe(glob: string): RegExp {
  // placeholders first, so the `*` pass does not rewrite the `.*` produced for `**`
  const re = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*')
    .replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*');
  return new RegExp('^' + re + '$');
}
