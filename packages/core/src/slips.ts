import type { Diagnostic } from './parser';
import type { CallFact, ClassFact, FileFacts, MethodFact } from './facts';

/**
 * Named parameters of the HTTP client calls the lab teaches, and hints for the slips students make with them
 * (`body:` on dio, `header:` on http, `headers:` straight on dio.post …). A wrong named argument is a compile
 * error in Dart, so these become diagnostics with the analyzer's wording plus a sentence that names the fix.
 */

type Client = 'http' | 'dio';

const HTTP_PARAMS: Record<string, string[]> = {
  get: ['headers'], head: ['headers'], read: ['headers'], readBytes: ['headers'],
  post: ['headers', 'body', 'encoding'], put: ['headers', 'body', 'encoding'], patch: ['headers', 'body', 'encoding'], delete: ['headers', 'body', 'encoding'],
};
const DIO_PARAMS: Record<string, string[]> = {
  get: ['data', 'queryParameters', 'options', 'cancelToken', 'onReceiveProgress'],
  post: ['data', 'queryParameters', 'options', 'cancelToken', 'onSendProgress', 'onReceiveProgress'],
  put: ['data', 'queryParameters', 'options', 'cancelToken', 'onSendProgress', 'onReceiveProgress'],
  patch: ['data', 'queryParameters', 'options', 'cancelToken', 'onSendProgress', 'onReceiveProgress'],
  delete: ['data', 'queryParameters', 'options', 'cancelToken'],
  head: ['data', 'queryParameters', 'options', 'cancelToken'],
};
const OPTIONS_PARAMS = ['method', 'sendTimeout', 'receiveTimeout', 'extra', 'headers', 'preserveHeaderCase', 'responseType', 'contentType', 'validateStatus',
  'receiveDataWhenStatusError', 'followRedirects', 'maxRedirects', 'persistentConnection', 'requestEncoder', 'responseDecoder', 'listFormat'];
const BASE_OPTIONS_PARAMS = [...OPTIONS_PARAMS, 'baseUrl', 'queryParameters', 'connectTimeout'];

/** Hand-written hints for the common slips; anything else gets a "did you mean" from the closest name. */
function hint(owner: string, verb: string, arg: string): string | undefined {
  const a = arg.toLowerCase();
  if (owner === 'dio') {
    if (a === 'body' || a === 'json') return `Dio's ${verb} takes \`data:\`, not \`${arg}:\`. Pass the Map itself: dio encodes it to JSON and sets the Content-Type for you.`;
    if (a === 'headers' || a === 'header') return `Dio's ${verb} has no \`${arg}:\` parameter. Put headers in \`options: Options(headers: {...})\`, or once for every request in BaseOptions or an interceptor.`;
    if (/^(query|params|queryparams|queryparam|queryparameter)$/.test(a)) return `Use \`queryParameters:\` for ?key=value pairs.`;
    if (/timeout/.test(a)) return `Dio's ${verb} has no timeout parameter. Use \`options: Options(receiveTimeout: const Duration(seconds: 10))\`, or connectTimeout in BaseOptions.`;
  }
  if (owner === 'http') {
    if (a === 'header') return `http.${verb} has no parameter \`header\`; did you mean \`headers\`?`;
    if (a === 'data' || a === 'json') return `http.${verb} takes \`body:\`, not \`${arg}:\`. With package:http the body is a String: \`body: jsonEncode({...})\` plus a Content-Type header.`;
  }
  if (owner === 'Options' || owner === 'BaseOptions') {
    if (a === 'header') return `${owner} has no parameter \`header\`; did you mean \`headers\`?`;
    if (a === 'baseurl' || a === 'base_url' || a === 'url') return owner === 'BaseOptions' ? `did you mean \`baseUrl\`? (the casing matters)` : `Options has no base URL; set \`baseUrl\` in BaseOptions, or pass the full URL to the call.`;
    if (a === 'timeout') return owner === 'BaseOptions' ? `use \`connectTimeout\` (and \`receiveTimeout\`).` : `use \`receiveTimeout\` or \`sendTimeout\`.`;
  }
  return undefined;
}

function closest(name: string, options: string[]): string | undefined {
  let best: string | undefined;
  let bestD = Infinity;
  for (const o of options) {
    const d = distance(name.toLowerCase(), o.toLowerCase());
    if (d < bestD) { bestD = d; best = o; }
  }
  return best && bestD <= Math.max(2, Math.floor(name.length / 3)) ? best : undefined;
}

function distance(a: string, b: string): number {
  const dp = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as number[]);
  for (let j = 1; j <= b.length; j++) dp[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return dp[a.length][b.length];
}

export interface SlipContext { file: FileFacts; cls?: ClassFact; method?: MethodFact }

/** Diagnostics for named arguments that the client call does not have. `typeOf` resolves a call's receiver type. */
export function namedArgDiagnostics(f: FileFacts, typeOf: (ctx: SlipContext, c: CallFact) => string | undefined): Diagnostic[] {
  const out: Diagnostic[] = [];
  const seen = new Set<CallFact['node']['id']>();
  const owners: SlipContext[] = [
    ...f.classes.flatMap((cls) => [...cls.constructors, ...cls.methods].map((method) => ({ file: f, cls, method }))),
    ...f.functions.map((method) => ({ file: f, method })),
  ];
  const visit = (c: CallFact, ctx: SlipContext) => {
    if (seen.has(c.node.id)) return;
    seen.add(c.node.id);
    let owner: string | undefined;
    let allowed: string[] | undefined;
    let what = '';
    if (c.name === 'Options' || c.name === 'BaseOptions') {
      if (!c.isConstructor && c.receiver) return;
      owner = c.name; allowed = c.name === 'Options' ? OPTIONS_PARAMS : BASE_OPTIONS_PARAMS; what = c.name;
    } else {
      const client = clientOf(ctx, c, typeOf);
      if (!client) return;
      allowed = (client === 'http' ? HTTP_PARAMS : DIO_PARAMS)[c.name];
      if (!allowed) return;
      owner = client; what = client === 'http' ? `http.${c.name}` : `Dio.${c.name}`;
    }
    for (const a of c.args) {
      if (!a.name || allowed.includes(a.name)) continue;
      const extra = hint(owner, c.name, a.name) ?? (closest(a.name, allowed) ? `did you mean \`${closest(a.name, allowed)}\`?` : `${what} takes: ${allowed.join(', ')}.`);
      const at = a.labelAt ?? { line: c.line, col: c.col, endCol: c.col + c.callee.length };
      out.push({
        file: f.path, line: at.line, col: at.col, endCol: at.endCol, severity: 'error', code: 'undefined_named_parameter',
        message: `The named parameter '${a.name}' isn't defined for ${what}. ${extra}`,
        compilerText: [`${f.path}:${at.line}:${at.col}: Error: No named parameter with the name '${a.name}'.`, `  ${extra}`],
      });
    }
  };
  for (const ctx of owners) for (const c of ctx.method!.calls) visit(c, ctx);
  for (const c of f.calls) visit(c, { file: f, cls: f.classes.find((k) => c.line >= k.line && c.line <= k.endLine) });
  return out;
}

export function clientOf(ctx: SlipContext, c: CallFact, typeOf: (ctx: SlipContext, c: CallFact) => string | undefined): Client | undefined {
  const t = typeOf(ctx, c);
  if (t === 'package:http' || t === 'Client') return 'http';
  if (t === 'Dio') return 'dio';
  if (!t && c.receiver) {
    if (/^_?dio$/i.test(c.receiver) || /\.dio$/.test(c.receiver) || /^Dio\(.*\)$/.test(c.receiver)) return 'dio';
    if (/^http$/.test(c.receiver)) return 'http';
  }
  return undefined;
}
