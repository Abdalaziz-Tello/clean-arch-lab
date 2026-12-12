import type { DartParser, Diagnostic } from './parser';
import { namedArgDiagnostics } from './slips';
import { extractFacts, baseType, type CallFact, type ClassFact, type FieldFact, type FileFacts, type MethodFact } from './facts';

/** Packages that are always resolvable (Flutter SDK). */
export const SDK_PACKAGES = new Set(['flutter', 'flutter_test', 'flutter_localizations']);

export interface Project {
  appPackage: string;
  files: Map<string, FileFacts>;
  /** Non-dart files (pubspec.yaml). */
  texts: Map<string, string>;
  installed: Set<string>;
  diagnostics: Diagnostic[];
  classByName(name: string): { file: FileFacts; cls: ClassFact } | undefined;
  topLevelByName(name: string): { file: FileFacts; field: FieldFact } | undefined;
  /** Resolve an import URI from a file to a project path (lib/...), or undefined for external URIs. */
  resolveUri(from: string, uri: string): string | undefined;
  /** Classes visible in a file (own + imported project files, following exports). */
  visibleClasses(path: string): Set<string>;
  fileHasErrors(path: string): boolean;
}

export interface BuildProjectOptions {
  appPackage: string;
  installed: Iterable<string>;
}

export function buildProject(parser: DartParser, sources: Record<string, string>, opts: BuildProjectOptions): Project {
  const files = new Map<string, FileFacts>();
  const texts = new Map<string, string>();
  for (const [path, src] of Object.entries(sources)) {
    if (path.endsWith('.dart')) files.set(path, extractFacts(parser.parse(path, src)));
    else texts.set(path, src);
  }
  const installed = new Set(opts.installed);
  const classIndex = new Map<string, { file: FileFacts; cls: ClassFact }>();
  const topIndex = new Map<string, { file: FileFacts; field: FieldFact }>();
  for (const f of files.values()) {
    for (const c of f.classes) if (!classIndex.has(c.name)) classIndex.set(c.name, { file: f, cls: c });
    for (const t of f.topLevel) if (!topIndex.has(t.name)) topIndex.set(t.name, { file: f, field: t });
  }

  const resolveUri = (from: string, uri: string): string | undefined => {
    if (uri.startsWith('package:' + opts.appPackage + '/')) return 'lib/' + uri.slice(('package:' + opts.appPackage + '/').length);
    if (/^(package|dart):/.test(uri)) return undefined;
    const parts = from.split('/').slice(0, -1);
    for (const seg of uri.split('/')) {
      if (seg === '..') parts.pop();
      else if (seg !== '.') parts.push(seg);
    }
    return parts.join('/');
  };

  const visibleCache = new Map<string, Set<string>>();
  const exportsOf = (path: string, seen: Set<string>): string[] => {
    if (seen.has(path)) return [];
    seen.add(path);
    const f = files.get(path);
    if (!f) return [];
    const out = f.classes.map((c) => c.name);
    for (const e of f.imports.filter((i) => i.kind === 'export')) {
      const p = resolveUri(path, e.uri);
      if (p) out.push(...exportsOf(p, seen));
    }
    return out;
  };
  const visibleClasses = (path: string): Set<string> => {
    const hit = visibleCache.get(path);
    if (hit) return hit;
    const f = files.get(path);
    const set = new Set<string>(f ? f.classes.map((c) => c.name) : []);
    for (const i of f?.imports ?? []) {
      const p = resolveUri(path, i.uri);
      if (p) for (const n of exportsOf(p, new Set())) set.add(n);
    }
    visibleCache.set(path, set);
    return set;
  };

  const diagnostics: Diagnostic[] = [];
  for (const f of files.values()) {
    diagnostics.push(...f.parsed.syntaxErrors);
    for (const imp of f.imports) {
      const m = /^package:([^/]+)\//.exec(imp.uri);
      if (m && m[1] !== opts.appPackage && !installed.has(m[1]) && !SDK_PACKAGES.has(m[1])) {
        diagnostics.push({
          file: f.path, line: imp.line, col: imp.col, endCol: imp.col + imp.uri.length + 2, severity: 'error', code: 'uri_does_not_exist',
          message: `Target of URI doesn't exist: '${imp.uri}'. Try creating the file referenced by the URI, or try using a URI for a file that does exist.`,
          compilerText: [
            `Error: Couldn't resolve the package '${m[1]}' in '${imp.uri}'.`,
            `${f.path}:${imp.line}:${imp.col}: Error: Not found: '${imp.uri}'`,
            `import '${imp.uri}';`,
            `       ^`,
          ],
        });
        continue;
      }
      const p = resolveUri(f.path, imp.uri);
      if (p && !files.has(p)) {
        diagnostics.push({
          file: f.path, line: imp.line, col: imp.col, endCol: imp.col + imp.uri.length + 2, severity: 'error', code: 'uri_does_not_exist',
          message: `Target of URI doesn't exist: '${imp.uri}'. Try creating the file referenced by the URI, or try using a URI for a file that does exist.`,
          compilerText: [`${f.path}:${imp.line}:${imp.col}: Error: Error when reading '${p}': No such file or directory`],
        });
      }
    }
    diagnostics.push(...undefinedTypes(f, classIndex, visibleClasses(f.path)));
  }

  const project: Project = {
    appPackage: opts.appPackage, files, texts, installed, diagnostics,
    classByName: (n) => classIndex.get(n),
    topLevelByName: (n) => topIndex.get(n),
    resolveUri, visibleClasses,
    fileHasErrors: (p) => diagnostics.some((d) => d.file === p && d.severity === 'error'),
  };
  // wrong named arguments on http/dio calls (`body:` on dio, `header:` on http): compile errors with a hint
  for (const f of files.values()) {
    if (f.parsed.syntaxErrors.length) continue;
    diagnostics.push(...namedArgDiagnostics(f, (ctx, c) => resolveReceiverType(project, ctx, c)));
  }
  return project;
}

/** Project classes used in a file without an import that makes them visible. */
function undefinedTypes(f: FileFacts, index: Map<string, unknown>, visible: Set<string>): Diagnostic[] {
  const used = new Set<string>();
  const addType = (t?: string) => { for (const m of (t ?? '').matchAll(/[A-Z]\w*/g)) used.add(m[0]); };
  const addMethod = (m: MethodFact) => {
    addType(m.returnType);
    m.params.forEach((p) => addType(p.type));
    m.locals.forEach((l) => addType(l.type));
    m.calls.forEach((c) => addCall(c));
  };
  const addCall = (c: CallFact) => {
    if (c.isConstructor) used.add(c.name);
    c.typeArgs.forEach(addType);
    const head = c.callee.split('.')[0];
    if (/^[A-Z]/.test(head)) used.add(head);
  };
  for (const c of f.classes) {
    addType(c.extendsText);
    c.implements.forEach(addType);
    c.mixins.forEach(addType);
    c.fields.forEach((x) => addType(x.type));
    c.constructors.forEach(addMethod);
    c.methods.forEach(addMethod);
  }
  f.functions.forEach(addMethod);
  f.topLevel.forEach((x) => addType(x.type));
  f.calls.forEach(addCall);
  const out: Diagnostic[] = [];
  const src = f.parsed.source.split('\n');
  for (const name of used) {
    if (!index.has(name) || visible.has(name)) continue;
    // locate first use outside import lines
    let line = 1, col = 1;
    for (let i = 0; i < src.length; i++) {
      if (/^\s*(import|export)\b/.test(src[i])) continue;
      const m = new RegExp(`\\b${name}\\b`).exec(src[i]);
      if (m) { line = i + 1; col = m.index + 1; break; }
    }
    out.push({
      file: f.path, line, col, endCol: col + name.length, severity: 'error', code: 'undefined_class',
      message: `Undefined class '${name}'. Try changing the name to the name of an existing class, or creating a class with the name '${name}'. (Missing import?)`,
      compilerText: [`${f.path}:${line}:${col}: Error: Type '${name}' not found.`],
    });
  }
  return out;
}

// ------------------------------------------------------------------ type resolution

export interface MemberContext { file: FileFacts; cls?: ClassFact; method?: MethodFact }

/** Best-effort static type of an expression chain like `_dio`, `this._prefs`, `context.read<AuthBloc>()`. */
export function resolveReceiverType(project: Project, ctx: MemberContext, call: CallFact): string | undefined {
  if (call.receiverTypeArg) return call.receiverTypeArg;
  if (!call.receiver) return undefined;
  const segs = call.receiver.replace(/\(\)/g, '').split('.');
  if (segs[0] === 'this') segs.shift();
  if (segs[0] === 'widget' && ctx.cls) {
    const widget = /State<(\w+)>/.exec(ctx.cls.extendsText ?? '')?.[1];
    const w = widget ? project.classByName(widget) : undefined;
    if (w && segs[1]) return typeOfName(project, { file: w.file, cls: w.cls }, segs[1]);
    return undefined;
  }
  if (segs.length === 1) {
    if (/^[A-Z]/.test(segs[0])) return segs[0];
    const imp = ctx.file.imports.find((i) => i.prefix === segs[0]);
    if (imp) return 'package:' + (/^package:([^/]+)/.exec(imp.uri)?.[1] ?? imp.uri);
    return typeOfName(project, ctx, segs[0]);
  }
  return undefined;
}

export function typeOfName(project: Project, ctx: MemberContext, name: string): string | undefined {
  const m = ctx.method;
  const p = m?.params.find((x) => x.name === name);
  if (p) return baseType(p.type) ?? (p.isThis ? fieldType(ctx.cls, name) : undefined);
  const l = m?.locals.find((x) => x.name === name);
  if (l) return baseType(l.type) ?? inferInit(l.init?.map((n) => n.text).join('') ?? '');
  const ft = fieldType(ctx.cls, name);
  if (ft) return ft;
  const top = ctx.file.topLevel.find((x) => x.name === name) ?? project.topLevelByName(name)?.field;
  if (top) return baseType(top.type) ?? inferInit(top.init?.map((n) => n.text).join('') ?? '');
  return undefined;
}

function fieldType(cls: ClassFact | undefined, name: string): string | undefined {
  const f = cls?.fields.find((x) => x.name === name);
  if (!f) return undefined;
  return baseType(f.type) ?? inferInit(f.init?.map((n) => n.text).join('') ?? '');
}

/** Infer a type from an initializer: `Dio(...)`, `GetIt.instance`, `await SharedPreferences.getInstance()`, `sl<T>()`. */
export function inferInit(text: string): string | undefined {
  const t = text.replace(/^await\s*/, '').replace(/^const\s+/, '').replace(/^new\s+/, '').trim();
  let m = /^\w+<(\w+)>\(\)$/.exec(t);
  if (m) return m[1];
  m = /^([A-Z]\w*)(?:\.(\w+))?/.exec(t);
  if (m) return m[1];
  return undefined;
}

/** Constructor dependencies (types) of a class: explicit param types, `this.x` field types, and initializer targets. */
export function constructorDeps(cls: ClassFact): { name: string; type: string; line: number }[] {
  const out: { name: string; type: string; line: number }[] = [];
  for (const c of cls.constructors) {
    for (const p of c.params) {
      if (p.isSuper) continue;
      const t = baseType(p.type) ?? (p.isThis ? baseType(cls.fields.find((f) => f.name === p.name)?.type) : undefined);
      if (t) out.push({ name: p.name, type: t, line: p.line });
    }
  }
  return out;
}

/** Calls in a class (all methods + constructors), or a single method. */
export function callsIn(file: FileFacts, className?: string, methodName?: string): { calls: CallFact[]; ctx: MemberContext[] } {
  if (!className) {
    return { calls: file.calls, ctx: [{ file }] };
  }
  const cls = file.classes.find((c) => c.name === className);
  if (!cls) return { calls: [], ctx: [] };
  const methods = [...cls.constructors, ...cls.methods].filter((m) => !methodName || m.name === methodName);
  return { calls: methods.flatMap((m) => m.calls), ctx: methods.map((m) => ({ file, cls, method: m })) };
}
