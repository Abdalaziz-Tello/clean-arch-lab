import type { RouteDefinition, ServerDefinition } from './lab-schema';
import type { DeviceState } from './device';

export interface HttpRequest {
  method: string;
  url: string;
  headers: Record<string, string>;
  /** Parsed JSON body, raw text, or form fields. */
  body?: unknown;
  bodyKind: 'none' | 'json' | 'text' | 'form';
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string>;
  body: unknown;
  latency: number;
  /** Set when no HTTP response exists (connection failure). */
  networkError?: string;
}

const get = (obj: unknown, path: string): unknown => path.split('.').reduce<unknown>((o, k) => (o == null ? undefined : (o as Record<string, unknown>)[k]), obj);

export class MockServer {
  constructor(private def: ServerDefinition, private device: DeviceState) {}

  get baseUrl() { return this.def.baseUrl; }

  tokens(): string[] {
    const out: string[] = [];
    for (const r of this.def.routes) if (r.handler.type === 'credentials') {
      const coll = this.def.data[r.handler.collection] as Record<string, unknown>[];
      const tk = r.handler.respond.token;
      for (const u of coll ?? []) { const t = tk && get(u, tk.replace(/^\$\./, '')); if (typeof t === 'string') out.push(t); }
    }
    return out;
  }

  handle(req: HttpRequest, online: boolean): HttpResponse {
    const latency = this.def.latency ?? 80;
    let url: URL;
    try {
      url = new URL(req.url);
      if (!/^https?:$/.test(url.protocol)) throw new Error();
    } catch {
      return { status: 0, headers: {}, body: null, latency: 0, networkError: `No host specified in URI ${req.url}` };
    }
    const base = new URL(this.def.baseUrl);
    if (!online) return { status: 0, headers: {}, body: null, latency: 0, networkError: `Failed host lookup: '${url.host}'` };
    if (url.host !== base.host) return { status: 0, headers: {}, body: null, latency: 0, networkError: `Failed host lookup: '${url.host}'` };
    const json = (status: number, body: unknown): HttpResponse => ({ status, headers: { 'content-type': 'application/json; charset=utf-8' }, body, latency });
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const prefix = base.pathname.replace(/\/+$/, '');
    if (prefix && !path.startsWith(prefix)) return json(404, { message: `Not found: ${req.method} ${path}` });
    const local = path.slice(prefix.length) || '/';
    const candidates = this.def.routes.map((r) => ({ r, params: match(r.path, local) })).filter((x) => x.params);
    if (!candidates.length) return json(404, { message: `Not found: ${req.method} ${local}` });
    const hit = candidates.find((c) => c.r.method === req.method.toUpperCase());
    if (!hit) return json(405, { message: `Method ${req.method} not allowed on ${local}. Use ${candidates.map((c) => c.r.method).join(', ')}.` });
    const { r, params } = hit as { r: RouteDefinition; params: Record<string, string> };
    if (r.auth === 'bearer') {
      const h = Object.entries(req.headers).find(([k]) => k.toLowerCase() === 'authorization')?.[1];
      const tok = h && /^Bearer (.+)$/.exec(h)?.[1];
      if (!tok || !this.tokens().includes(tok)) return json(401, { message: h ? 'Invalid token' : 'Missing Authorization header' });
    }
    if (r.requiredBody?.length) {
      if (req.bodyKind === 'none') return json(400, { message: `Missing JSON body with fields: ${r.requiredBody.join(', ')}` });
      if (req.bodyKind === 'form' || (req.bodyKind === 'text' && this.def.requireJsonContentType)) {
        return json(400, { message: 'Expected a JSON body (Content-Type: application/json). Did you jsonEncode the body and set the header?' });
      }
      const body = (req.bodyKind === 'text' ? safeParse(req.body as string) : req.body) as Record<string, unknown> | null;
      if (!body || typeof body !== 'object') return json(400, { message: 'Body is not a JSON object' });
      for (const k of r.requiredBody) if (body[k] == null || body[k] === '<?>') return json(400, { message: `Missing field: ${k}` });
    }
    const h = r.handler;
    const body = (req.bodyKind === 'text' ? safeParse(req.body as string) : req.body) as Record<string, unknown>;
    if (h.type === 'static') return json(h.status, subst(h.body, params));
    if (h.type === 'credentials') {
      const coll = (this.def.data[h.collection] as Record<string, unknown>[]) ?? [];
      const u = coll.find((x) => h.match.every((k) => x[k] === body?.[k]));
      if (!u) return json(h.failStatus, h.failBody);
      return json(200, Object.fromEntries(Object.entries(h.respond).map(([k, p]) => [k, get(u, p.replace(/^\$\./, ''))])));
    }
    if (h.type === 'record') {
      const coll = (this.def.data[h.collection] as Record<string, unknown>[]) ?? [];
      if (params.id && !coll.some((x) => x.id === params.id)) return json(404, { message: `Unknown session ${params.id}` });
      this.device.serverCheckIns.push({ sessionId: params.id, checkedAt: String(body?.checkedAt ?? '') });
      return json(h.status, subst(h.body, { ...params, ...Object.fromEntries(Object.entries(body ?? {}).map(([k, v]) => [k, String(v)])) }));
    }
    return json(500, { message: 'Unknown handler' });
  }

  /** Resolve `data.sessions.0` style paths into server fixture data. */
  sample(path: string): unknown {
    return get(this.def.data, path);
  }
}

function match(pattern: string, path: string): Record<string, string> | null {
  const a = pattern.split('/').filter(Boolean);
  const b = path.split('/').filter(Boolean);
  if (a.length !== b.length) return null;
  const out: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    if (a[i].startsWith('{')) out[a[i].slice(1, -1)] = decodeURIComponent(b[i]);
    else if (a[i] !== b[i]) return null;
  }
  return out;
}

function safeParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return null; }
}

function subst(v: unknown, vars: Record<string, string>): unknown {
  if (typeof v === 'string') return v.replace(/\{(\w+)\}/g, (m, k) => vars[k] ?? m);
  if (Array.isArray(v)) return v.map((x) => subst(x, vars));
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, subst(x, vars)]));
  return v;
}
