import type { CodeRef } from './lab-schema';
import { analyseLambda, type CallFact, type ClassFact, type FileFacts, type MethodFact } from './facts';
import type { Project, MemberContext } from './project';
import { resolveReceiverType, typeOfName } from './project';
import { evalNodes, isJson, toJsonValue, UNKNOWN, type EvalScope, type Val } from './eval';
import type { DeviceState } from './device';
import type { HttpRequest } from './server';
import type { SyntaxNode } from './parser';
import { clientOf as clientOfCall } from './slips';

export const HTTP_VERBS = ['get', 'post', 'put', 'patch', 'delete'];

export interface Located { file: FileFacts; cls?: ClassFact; method: MethodFact }

export function locate(project: Project, ref: CodeRef): Located | { error: string } {
  const file = project.files.get(ref.file);
  if (!file) return { error: `${ref.file} is missing` };
  const cls = file.classes.find((c) => c.name === ref.class);
  if (!cls) return { error: `class ${ref.class} not found in ${ref.file}` };
  const method = [...cls.methods, ...cls.constructors].find((m) => m.name === ref.method);
  if (!method) return { error: `${ref.class}.${ref.method}() not found in ${ref.file}` };
  return { file, cls, method };
}

export interface BuiltRequest {
  client: 'http' | 'dio';
  request: HttpRequest;
  call: CallFact;
  at: Located;
  /** Problems that make the request impossible to verify statically. */
  unverified?: string;
  /** A compile-time problem in how the client is called (message as the analyzer prints it). */
  compileError?: string;
  baseUrl?: string;
  path?: string;
  timeout?: string;
  interceptorHeaders: string[];
  /** Headers set per request with `options: Options(headers: ...)` (dio). */
  optionHeaders: string[];
  decodesManually: boolean;
}

/** Find the HTTP call in a method and build the request it would send. */
export function buildRequest(project: Project, at: Located, inputs: Record<string, string>, device: DeviceState, now: string): BuiltRequest | { error: string } {
  const ctx: MemberContext = { file: at.file, cls: at.cls, method: at.method };
  const call = at.method.calls.find((c) => HTTP_VERBS.includes(c.name) && clientOf(project, ctx, c));
  if (!call) return { error: `no HTTP call (get/post/...) found in ${at.cls?.name}.${at.method.name}()` };
  const client = clientOf(project, ctx, call)!;
  const scope: EvalScope = { project, file: at.file, cls: at.cls, method: at.method, inputs, now };
  const method = call.name.toUpperCase();
  const pos = call.args.filter((a) => !a.name);
  const namedArg = (n: string) => call.args.find((a) => a.name === n);
  const decodesManually = at.method.calls.some((c) => c.name === 'jsonDecode' || c.callee === 'json.decode');
  const headers: Record<string, string> = {};
  let unverified: string | undefined;
  let compileError: string | undefined;
  let url = '';
  let baseUrl: string | undefined;
  let path: string | undefined;
  let timeout: string | undefined;
  const interceptorHeaders: string[] = [];
  const optionHeaders: string[] = [];
  let body: unknown;
  let bodyKind: HttpRequest['bodyKind'] = 'none';

  const first = pos[0];
  const v = first ? evalNodes(first.nodes, scope) : UNKNOWN;
  if (client === 'http') {
    if (first && first.nodes.length === 1 && first.nodes[0].type === 'string_literal') {
      compileError = `The argument type 'String' can't be assigned to the parameter type 'Uri'. Use Uri.parse('...').`;
    }
    if (typeof v !== 'string') unverified = `the URL passed to http.${call.name}() could not be evaluated (use a string literal or a const)`;
    else url = v;
    const h = namedArg('headers');
    if (h) {
      const hv = evalNodes(h.nodes, scope);
      if (hv && typeof hv === 'object' && !Array.isArray(hv) && !isJson(hv)) for (const [k, x] of Object.entries(hv)) headers[k] = typeof x === 'string' ? x : '<?>';
    }
    const b = namedArg('body');
    if (b) {
      const bv = evalNodes(b.nodes, scope);
      if (isJson(bv)) {
        body = JSON.stringify(toJsonValue(bv.__json));
        bodyKind = Object.entries(headers).some(([k, x]) => k.toLowerCase() === 'content-type' && /json/.test(x)) ? 'json' : 'text';
        if (bodyKind === 'json') body = toJsonValue(bv.__json);
        else headers['content-type'] = 'text/plain; charset=utf-8';
      } else if (bv && typeof bv === 'object') {
        body = toJsonValue(bv); bodyKind = 'form';
        headers['content-type'] = 'application/x-www-form-urlencoded; charset=utf-8';
      } else if (typeof bv === 'string') { body = bv; bodyKind = 'text'; }
      else unverified ??= 'the request body could not be evaluated';
    }
  } else {
    const dio = findDioConfig(project, device, inputs, now);
    baseUrl = dio.baseUrl;
    timeout = dio.timeout;
    Object.assign(headers, dio.headers);
    interceptorHeaders.push(...Object.keys(dio.interceptorHeaders));
    Object.assign(headers, dio.interceptorHeaders);
    if (dio.unverified) unverified = dio.unverified;
    if (first && /^Uri\.(parse|tryParse)\s*\(/.test(first.text)) {
      compileError = `The argument type 'Uri' can't be assigned to the parameter type 'String'. Dio's ${call.name} takes the URL as a String: drop Uri.parse(...) (or call ${call.name}Uri(...) if you really have a Uri).`;
    }
    if (typeof v !== 'string') unverified ??= `the path passed to dio.${call.name}() could not be evaluated (use a string literal or a const)`;
    else {
      path = v;
      url = /^https?:/.test(v) ? v : (baseUrl ?? '') + v;
    }
    // per-request Options(headers: {...}) override BaseOptions and interceptor headers, like dio merges them
    const o = namedArg('options');
    if (o) {
      const inArg = (c: CallFact) => o.nodes.some((n) => c.node.startIndex >= n.startIndex && c.node.endIndex <= n.endIndex);
      const opt = at.method.calls.find((c) => c.name === 'Options' && inArg(c));
      const oh = opt?.args.find((x) => x.name === 'headers');
      if (oh) {
        const hv = evalNodes(oh.nodes, scope);
        if (hv && typeof hv === 'object' && !Array.isArray(hv) && !isJson(hv)) for (const [k, x] of Object.entries(hv)) { optionHeaders.push(k); headers[k] = typeof x === 'string' ? x : '<?>'; }
        else unverified ??= 'Options(headers: ...) could not be evaluated (use a Map literal)';
      }
      const rt = opt?.args.find((x) => x.name === 'receiveTimeout' || x.name === 'sendTimeout');
      if (rt && !timeout) timeout = rt.nodes.map((n) => n.text).join('');
    }
    const d = namedArg('data');
    if (d) {
      const dv = evalNodes(d.nodes, scope);
      if (dv === UNKNOWN) unverified ??= 'the request data could not be evaluated';
      else { body = isJson(dv) ? toJsonValue(dv.__json) : toJsonValue(dv); bodyKind = 'json'; headers['content-type'] = 'application/json'; }
    }
  }
  // slips around the response: a missing `await`, or package:http's `.body` on a dio Response
  const resLocal = at.method.locals.find((l) => l.init?.some((n) => n.startIndex <= call.node.startIndex && n.endIndex >= call.node.endIndex));
  if (resLocal && !compileError) {
    const bodyText = at.method.body?.text ?? '';
    const first = resLocal.init?.[0];
    const awaited = first?.type === 'await_expression' || /^await\b/.test(first?.text ?? '');
    const uses = (prop: string) => new RegExp(`\\b${resLocal.name}\\.${prop}\\b`).test(bodyText);
    const respType = client === 'dio' ? 'Response<dynamic>' : 'Response';
    if (!awaited && (uses('data') || uses('body') || uses('statusCode'))) {
      compileError = `The getter '${uses('data') ? 'data' : uses('body') ? 'body' : 'statusCode'}' isn't defined for the type 'Future<${respType}>'. ${call.callee}(...) returns a Future: write \`final ${resLocal.name} = await ${call.callee}(...)\`.`;
    } else if (client === 'dio' && uses('body')) {
      compileError = `The getter 'body' isn't defined for the type 'Response<dynamic>'. With dio use \`${resLocal.name}.data\`: it is already decoded JSON (a Map), so no jsonDecode.`;
    }
  }
  if (bodyKind === 'json' && body && typeof body === 'object' && Object.values(body as object).some((x) => x === '<?>')) {
    const k = Object.entries(body as object).find(([, x]) => x === '<?>')![0];
    unverified ??= `the value of "${k}" in the body could not be evaluated`;
  }
  return { client, request: { method, url, headers, body, bodyKind }, call, at, unverified, compileError, baseUrl, path, timeout, interceptorHeaders, optionHeaders, decodesManually };
}

function clientOf(project: Project, ctx: MemberContext, c: CallFact): 'http' | 'dio' | undefined {
  return clientOfCall(ctx, c, (x, call) => resolveReceiverType(project, x, call));
}

interface DioConfig { baseUrl?: string; timeout?: string; headers: Record<string, string>; interceptorHeaders: Record<string, string>; unverified?: string }

/** Read BaseOptions(baseUrl, connectTimeout, headers) and interceptors from the whole project. */
export function findDioConfig(project: Project, device: DeviceState, inputs: Record<string, string>, now: string): DioConfig {
  const out: DioConfig = { headers: {}, interceptorHeaders: {} };
  for (const file of project.files.values()) {
    const owners: { cls?: ClassFact; m: MethodFact }[] = [
      ...file.classes.flatMap((cls) => [...cls.constructors, ...cls.methods].map((m) => ({ cls, m }))),
      ...file.functions.map((m) => ({ m })),
    ];
    // field initializers like `final Dio dio = Dio(BaseOptions(...))`
    const allCalls = file.calls;
    for (const c of allCalls) {
      if (c.name !== 'BaseOptions') continue;
      const owner = owners.find((o) => o.m.body && c.node.startIndex >= o.m.body.startIndex && c.node.endIndex <= o.m.body.endIndex);
      const cls = owner?.cls ?? file.classes.find((k) => c.node.startIndex >= 0 && c.line >= k.line && c.line <= k.endLine);
      const scope: EvalScope = { project, file, cls, method: owner?.m, inputs, now };
      const b = c.args.find((a) => a.name === 'baseUrl');
      if (b) {
        const v = evalNodes(b.nodes, scope);
        if (typeof v === 'string') out.baseUrl = v; else out.unverified = 'BaseOptions.baseUrl could not be evaluated (use a string literal or a const)';
      }
      const t = c.args.find((a) => a.name === 'connectTimeout');
      if (t) out.timeout = t.nodes.map((n) => n.text).join('');
      const h = c.args.find((a) => a.name === 'headers');
      if (h) {
        const v = evalNodes(h.nodes, scope);
        if (v && typeof v === 'object' && !Array.isArray(v)) for (const [k, x] of Object.entries(v)) out.headers[k] = typeof x === 'string' ? x : '<?>';
      }
    }
    // interceptors: InterceptorsWrapper(onRequest: (options, handler) {...}) or class X extends Interceptor { onRequest(...) }
    const lambdas: { fn: MethodFact; cls?: ClassFact }[] = [];
    for (const c of allCalls) {
      if (c.name !== 'InterceptorsWrapper') continue;
      const a = c.args.find((x) => x.name === 'onRequest');
      const fnNode = a?.nodes.find((n) => n.type === 'function_expression');
      const cls = file.classes.find((k) => c.line >= k.line && c.line <= k.endLine);
      if (fnNode) lambdas.push({ fn: analyseLambda(fnNode), cls });
    }
    for (const cls of file.classes) {
      if (/^(Interceptor|QueuedInterceptor)$/.test(cls.extends ?? '')) {
        const m = cls.methods.find((x) => x.name === 'onRequest');
        if (m) lambdas.push({ fn: m, cls });
      }
    }
    for (const { fn, cls } of lambdas) {
      const vars: Record<string, Val> = {};
      for (const l of fn.locals) {
        const read = l.init && findStorageCallIn(project, { file, cls, method: fn }, 'read', l.init);
        if (read && 'key' in read) vars[l.name] = (read.store === 'secure' ? device.secure : device.prefs)[read.key] ?? null;
      }
      for (const asg of fn.indexAssignments) {
        if (!/headers$/.test(asg.target)) continue;
        const v = evalNodes(asg.value, { project, file, cls, method: fn, inputs, vars, now });
        const valueText = asg.value.map((n) => n.text).join('');
        // `if (token != null) headers[...] = 'Bearer $token'`: skipped only when this value uses the null variable
        const guarded = Object.entries(vars).some(([n, x]) => x === null && new RegExp(`\\b${n}\\b`).test(valueText) && new RegExp(`if\\s*\\(\\s*${n}\\s*!=\\s*null`).test(fn.body?.text ?? ''));
        if (guarded) continue;
        out.interceptorHeaders[asg.key] = typeof v === 'string' ? v : v === UNKNOWN ? '<?>' : String(v);
      }
    }
  }
  return out;
}

// ------------------------------------------------------------ storage calls

const WRITE_PREFS = ['setString', 'setStringList', 'setBool', 'setInt'];
const READ_PREFS = ['getString', 'getStringList', 'getBool', 'getInt'];
const CLEAR_PREFS = ['remove'];

export interface StorageCall { store: 'prefs' | 'secure'; key: string; call: CallFact; file: FileFacts; line: number }

/**
 * Find the storage call a method performs (`prefs.setString('token', …)`, `storage.read(key: 'token')`),
 * following calls into other project classes (e.g. `_local.saveToken(t)`), up to 3 levels deep.
 */
export function findStorageCall(project: Project, at: Located | MemberContext, op: 'write' | 'read' | 'clear', store?: 'prefs' | 'secure', depth = 0): StorageCall | { error: string } {
  const method = (at as MemberContext).method;
  if (!method) return { error: 'no method' };
  const ctx: MemberContext = { file: at.file, cls: at.cls, method };
  for (const c of method.calls) {
    const hit = storageCallFrom(project, ctx, c, op, store);
    if (hit) return hit;
  }
  if (depth < 3) {
    for (const c of method.calls) {
      const t = resolveReceiverType(project, ctx, c);
      const target = t ? project.classByName(t) : undefined;
      const m = target?.cls.methods.find((x) => x.name === c.name);
      if (target && m) {
        const r = findStorageCall(project, { file: target.file, cls: target.cls, method: m }, op, store, depth + 1);
        if ('key' in r) return r;
      }
    }
  }
  return { error: `no ${op === 'write' ? 'storage write' : op === 'read' ? 'storage read' : 'storage remove'} found in ${at.cls?.name ?? ''}.${method.name}()` };
}

/** Storage read inside an initializer expression (interceptor `final token = await _local.readToken();`). */
function findStorageCallIn(project: Project, ctx: MemberContext, op: 'read', nodes: SyntaxNode[]): StorageCall | undefined {
  const text = nodes.map((n) => n.text).join('');
  const calls = ctx.method!.calls.filter((c) => nodes.some((n) => c.node.startIndex >= n.startIndex && c.node.endIndex <= n.endIndex));
  void text;
  for (const c of calls) {
    const hit = storageCallFrom(project, ctx, c, op);
    if (hit) return hit;
    const t = resolveReceiverType(project, ctx, c);
    const target = t ? project.classByName(t) : undefined;
    const m = target?.cls.methods.find((x) => x.name === c.name);
    if (target && m) {
      const r = findStorageCall(project, { file: target.file, cls: target.cls, method: m }, op);
      if ('key' in r) return r;
    }
  }
  return undefined;
}

function storageCallFrom(project: Project, ctx: MemberContext, c: CallFact, op: 'write' | 'read' | 'clear', store?: 'prefs' | 'secure'): StorageCall | undefined {
  const t = resolveReceiverType(project, ctx, c) ?? (c.receiver ? typeOfName(project, ctx, c.receiver) : undefined);
  const isPrefs = t === 'SharedPreferences' || t === 'SharedPreferencesAsync' || (!t && /prefs/i.test(c.receiver ?? ''));
  const isSecure = t === 'FlutterSecureStorage' || (!t && /secure|storage/i.test(c.receiver ?? ''));
  const scope: EvalScope = { project, file: ctx.file, cls: ctx.cls, method: ctx.method, inputs: {} };
  if (isPrefs && (!store || store === 'prefs')) {
    const names = op === 'write' ? WRITE_PREFS : op === 'read' ? READ_PREFS : CLEAR_PREFS;
    if (!names.includes(c.name)) return undefined;
    const a = c.args.find((x) => !x.name);
    const k = a ? evalNodes(a.nodes, scope) : UNKNOWN;
    return { store: 'prefs', key: typeof k === 'string' ? k : '<?>', call: c, file: ctx.file, line: c.line };
  }
  if (isSecure && (!store || store === 'secure')) {
    const name = op === 'write' ? 'write' : op === 'read' ? 'read' : 'delete';
    if (c.name !== name) return undefined;
    const a = c.args.find((x) => x.name === 'key');
    const k = a ? evalNodes(a.nodes, scope) : UNKNOWN;
    return { store: 'secure', key: typeof k === 'string' ? k : '<?>', call: c, file: ctx.file, line: c.line };
  }
  return undefined;
}

/** `X.fromJson(...)` calls in a method and the keys each model's fromJson reads. */
export function modelReads(project: Project, at: Located): { model: string; arg: string; keys: { key: string; nullable: boolean; line: number; file: string }[] }[] {
  const out: { model: string; arg: string; keys: { key: string; nullable: boolean; line: number; file: string }[] }[] = [];
  const seen = new Set<string>();
  const visit = (calls: CallFact[]) => {
    for (const c of calls) {
      if (c.name !== 'fromJson' || !c.receiver || !/^[A-Z]/.test(c.receiver)) continue;
      const hit = project.classByName(c.receiver);
      const f = hit?.cls.methods.find((m) => m.name === 'fromJson');
      if (!hit || !f) continue;
      const param = f.params[0]?.name ?? 'json';
      const keys = f.indexReads.filter((r) => r.target === param || r.target.startsWith(param)).map((r) => ({ key: r.key, nullable: r.nullableCast, line: r.line, file: hit.file.path }));
      if (seen.has(c.receiver + c.args[0]?.text)) continue;
      seen.add(c.receiver + c.args[0]?.text);
      out.push({ model: c.receiver, arg: c.args[0]?.text ?? '', keys });
    }
  };
  visit(at.method.calls);
  return out;
}
