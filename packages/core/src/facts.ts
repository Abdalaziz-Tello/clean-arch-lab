import type { ParsedFile, SyntaxNode } from './parser';

export interface ImportFact { uri: string; line: number; col: number; kind: 'import' | 'export'; prefix?: string }
export interface ParamFact { name: string; type?: string; isThis: boolean; isSuper: boolean; named: boolean; line: number }
export interface FieldFact { name: string; type?: string; line: number; isStatic: boolean; isConst: boolean; isFinal: boolean; init?: SyntaxNode[] }
export interface ArgFact {
  name?: string; nodes: SyntaxNode[]; text: string;
  /** Position of the `name:` label of a named argument (1-based). */
  labelAt?: { line: number; col: number; endCol: number };
}
export interface CallFact {
  /** Dotted chain, e.g. `_dio.post`, `context.read().add`, `UserModel.fromJson`, `emit`. */
  callee: string;
  name: string;
  receiver?: string;
  /** Type argument of a generic receiver call, e.g. AuthBloc for `context.read<AuthBloc>().add`. */
  receiverTypeArg?: string;
  typeArgs: string[];
  args: ArgFact[];
  line: number;
  col: number;
  inTry: boolean;
  inCatch: boolean;
  /** Is this a `const X(...)`/`new X(...)` or an UpperCase identifier call. */
  isConstructor: boolean;
  node: SyntaxNode;
}
export interface IndexRead { key: string; line: number; target: string; nullableCast: boolean; cast?: string }
export interface TryFact { line: number; catches: string[]; tryCalls: CallFact[]; catchCalls: CallFact[] }
export interface LocalFact { name: string; type?: string; init?: SyntaxNode[]; line: number }

export interface MethodFact {
  name: string;
  kind: 'method' | 'getter' | 'setter' | 'factory' | 'constructor' | 'function';
  returnType?: string;
  params: ParamFact[];
  isAsync: boolean;
  isAbstract: boolean;
  line: number;
  endLine: number;
  body?: SyntaxNode;
  calls: CallFact[];
  indexReads: IndexRead[];
  tries: TryFact[];
  locals: LocalFact[];
  /** `.x` property names read anywhere in the body. */
  props: Set<string>;
  /** if-statements whose condition mentions statusCode and whose branch throws. */
  statusGuard: boolean;
  throws: boolean;
  /** Assignments `a.b['K'] = value` (interceptor headers). */
  indexAssignments: { target: string; key: string; value: SyntaxNode[]; line: number }[];
  /** Initializer list entries `field = expr` for constructors. */
  initializers: { field: string; value: SyntaxNode[] }[];
}

export interface ClassFact {
  name: string;
  line: number;
  endLine: number;
  isAbstract: boolean;
  modifiers: string[];
  extends?: string;
  extendsText?: string;
  implements: string[];
  mixins: string[];
  fields: FieldFact[];
  constructors: MethodFact[];
  methods: MethodFact[];
}

export interface FileFacts {
  path: string;
  imports: ImportFact[];
  classes: ClassFact[];
  functions: MethodFact[];
  topLevel: FieldFact[];
  /** Every call in the file (including top-level functions and initializers). */
  calls: CallFact[];
  parsed: ParsedFile;
}

const line = (n: SyntaxNode) => n.startPosition.row + 1;
const col = (n: SyntaxNode) => n.startPosition.column + 1;
const named = (n: SyntaxNode) => n.namedChildren.filter((c): c is SyntaxNode => !!c);
const kids = (n: SyntaxNode) => n.children.filter((c): c is SyntaxNode => !!c);

export function stripQuotes(s: string): string {
  let t = s;
  if (t.startsWith('r')) t = t.slice(1);
  for (const q of ["'''", '"""', "'", '"']) if (t.startsWith(q) && t.endsWith(q) && t.length >= q.length * 2) return t.slice(q.length, -q.length);
  return t;
}

/** Text of a type node sequence, normalised (no spaces). */
function typeText(nodes: SyntaxNode[]): string | undefined {
  const t = nodes.map((n) => n.text).join('').replace(/\s+/g, '');
  return t || undefined;
}

const TYPE_NODE = new Set(['type_identifier', 'type_arguments', 'nullable_type', 'void_type', 'function_type', 'record_type', '.']);

export function extractFacts(parsed: ParsedFile): FileFacts {
  const root = parsed.root;
  const facts: FileFacts = { path: parsed.path, imports: [], classes: [], functions: [], topLevel: [], calls: [], parsed };
  const children = kids(root);
  for (let i = 0; i < children.length; i++) {
    const c = children[i];
    switch (c.type) {
      case 'import_or_export': {
        const lit = c.descendantsOfType('string_literal')[0];
        if (!lit) break;
        const prefixNode = c.descendantsOfType('import_specification')[0];
        const prefix = prefixNode ? named(prefixNode).find((x) => x.type === 'identifier')?.text : undefined;
        facts.imports.push({ uri: stripQuotes(lit.text), line: line(lit), col: col(lit), kind: c.descendantsOfType('library_export').length ? 'export' : 'import', prefix });
        break;
      }
      case 'class_definition':
        facts.classes.push(extractClass(c));
        break;
      case 'function_signature': {
        const body = children[i + 1]?.type === 'function_body' ? children[i + 1] : undefined;
        facts.functions.push(buildMethod(c, body, 'function'));
        break;
      }
      case 'static_final_declaration_list':
      case 'initialized_identifier_list':
        facts.topLevel.push(...extractVarList(c, undefined, { isStatic: true, isConst: false, isFinal: true }));
        break;
    }
  }
  facts.calls = collectCalls(root);
  return facts;
}

function extractClass(node: SyntaxNode): ClassFact {
  const cls: ClassFact = {
    name: named(node).find((c) => c.type === 'identifier')?.text ?? '?',
    line: line(node), endLine: node.endPosition.row + 1,
    isAbstract: false, modifiers: [], implements: [], mixins: [], fields: [], constructors: [], methods: [],
  };
  for (const c of kids(node)) {
    if (['abstract', 'sealed', 'final', 'base', 'interface', 'mixin'].includes(c.type) || c.text === 'sealed' && c.type !== 'class_body') {
      if (c.type !== 'class_body' && c.type !== 'identifier') cls.modifiers.push(c.text);
    }
    if (c.type === 'superclass') {
      const ids = named(c).filter((x) => x.type === 'type_identifier');
      cls.extends = ids[0]?.text;
      cls.extendsText = c.text.replace(/^extends\s+/, '').replace(/\s+/g, '');
      const mix = named(c).find((x) => x.type === 'mixins');
      if (mix) cls.mixins = named(mix).filter((x) => x.type === 'type_identifier').map((x) => x.text);
    }
    if (c.type === 'interfaces') cls.implements = named(c).filter((x) => x.type === 'type_identifier').map((x) => x.text);
    if (c.type === 'mixins') cls.mixins = named(c).filter((x) => x.type === 'type_identifier').map((x) => x.text);
  }
  cls.isAbstract = cls.modifiers.includes('abstract') || cls.modifiers.includes('sealed') || cls.modifiers.includes('interface');
  const body = named(node).find((c) => c.type === 'class_body');
  if (!body) return cls;
  const members = kids(body);
  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    if (m.type === 'method_signature' || m.type === 'declaration') {
      const next = members[i + 1];
      const fnBody = next?.type === 'function_body' ? next : undefined;
      const sig = named(m);
      const ctor = sig.find((x) => x.type === 'constructor_signature' || x.type === 'constant_constructor_signature');
      const factory = sig.find((x) => x.type === 'factory_constructor_signature' || x.type === 'redirecting_factory_constructor_signature');
      const fn = sig.find((x) => x.type === 'function_signature');
      const getter = sig.find((x) => x.type === 'getter_signature');
      const setter = sig.find((x) => x.type === 'setter_signature');
      if (ctor) {
        const mf = buildMethod(ctor, fnBody, 'constructor');
        const inits = sig.find((x) => x.type === 'initializers');
        if (inits) mf.initializers = extractInitializers(inits);
        cls.constructors.push(mf);
      } else if (factory) {
        const ids = named(factory).filter((x) => x.type === 'identifier').map((x) => x.text);
        const mf = buildMethod(factory, fnBody, 'factory');
        mf.name = ids.slice(1).join('.') || ids[0];
        mf.returnType = cls.name;
        cls.methods.push(mf);
      } else if (fn) {
        cls.methods.push(buildMethod(fn, fnBody, 'method'));
      } else if (getter) {
        cls.methods.push(buildMethod(getter, fnBody, 'getter'));
      } else if (setter) {
        cls.methods.push(buildMethod(setter, fnBody, 'setter'));
      } else if (m.type === 'declaration') {
        const all = kids(m);
        const modifiers = { isStatic: all.some((x) => x.text === 'static'), isConst: all.some((x) => x.type === 'const_builtin'), isFinal: all.some((x) => x.type === 'final_builtin') };
        const list = sig.find((x) => x.type === 'initialized_identifier_list' || x.type === 'static_final_declaration_list');
        if (list) {
          const t = typeText(kids(m).filter((x) => TYPE_NODE.has(x.type)));
          cls.fields.push(...extractVarList(list, t, modifiers));
        }
      }
      if (fnBody) i++;
    }
  }
  return cls;
}

function extractVarList(list: SyntaxNode, type: string | undefined, mods: { isStatic: boolean; isConst: boolean; isFinal: boolean }): FieldFact[] {
  const out: FieldFact[] = [];
  if (!type && list.parent) {
    // top level: type nodes precede the list as siblings
    const sibs = kids(list.parent);
    const idx = sibs.findIndex((s) => s.id === list.id);
    const before: SyntaxNode[] = [];
    for (let j = idx - 1; j >= 0 && TYPE_NODE.has(sibs[j].type); j--) before.unshift(sibs[j]);
    type = typeText(before);
    if (sibs.slice(Math.max(0, idx - 3), idx).some((s) => s.type === 'const_builtin')) mods = { ...mods, isConst: true };
  }
  for (const d of named(list)) {
    const parts = named(d);
    const id = parts.find((x) => x.type === 'identifier');
    if (!id) continue;
    const init = parts.slice(parts.indexOf(id) + 1);
    out.push({ name: id.text, type, line: line(d), ...mods, init: init.length ? init : undefined });
  }
  return out;
}

function extractInitializers(inits: SyntaxNode): { field: string; value: SyntaxNode[] }[] {
  const out: { field: string; value: SyntaxNode[] }[] = [];
  for (const fi of inits.descendantsOfType('field_initializer')) {
    if (!fi) continue;
    const parts = named(fi);
    const id = parts.find((x) => x.type === 'identifier');
    if (id) out.push({ field: id.text, value: parts.slice(parts.indexOf(id) + 1) });
  }
  return out;
}

function extractParams(sig: SyntaxNode): ParamFact[] {
  const list = named(sig).find((x) => x.type === 'formal_parameter_list');
  if (!list) return [];
  const out: ParamFact[] = [];
  const visit = (n: SyntaxNode, isNamed: boolean) => {
    for (const p of named(n)) {
      if (p.type === 'optional_formal_parameters') { visit(p, p.text.trim().startsWith('{')); continue; }
      if (p.type !== 'formal_parameter') continue;
      const ctorParam = named(p).find((x) => x.type === 'constructor_param' || x.type === 'super_formal_parameter');
      if (ctorParam) {
        const ids = named(ctorParam).filter((x) => x.type === 'identifier');
        const t = typeText(kids(ctorParam).filter((x) => TYPE_NODE.has(x.type) && x.type !== '.'));
        out.push({ name: ids[ids.length - 1]?.text ?? '?', type: t, isThis: ctorParam.type === 'constructor_param' && ctorParam.text.includes('this.'), isSuper: ctorParam.text.startsWith('super.') || ctorParam.type === 'super_formal_parameter', named: isNamed, line: line(p) });
        continue;
      }
      const idNodes = named(p).filter((x) => x.type === 'identifier');
      const id = idNodes[idNodes.length - 1];
      const t = typeText(kids(p).filter((x) => TYPE_NODE.has(x.type)));
      out.push({ name: id?.text ?? '?', type: t, isThis: false, isSuper: false, named: isNamed, line: line(p) });
    }
  };
  visit(list, false);
  return out;
}

function buildMethod(sig: SyntaxNode, body: SyntaxNode | undefined, kind: MethodFact['kind']): MethodFact {
  const parts = kids(sig);
  const nameNode = parts.filter((x) => x.type === 'identifier');
  const name = kind === 'constructor' ? nameNode.map((x) => x.text).slice(1).join('.') || nameNode[0]?.text || '' : nameNode[nameNode.length - 1]?.text ?? nameNode[0]?.text ?? '';
  const idIdx = parts.findIndex((x) => x.type === 'identifier');
  const returnType = kind === 'constructor' || kind === 'factory' ? undefined : typeText(parts.slice(0, Math.max(0, idIdx)).filter((x) => TYPE_NODE.has(x.type)));
  const m: MethodFact = {
    name, kind, returnType, params: extractParams(sig),
    isAsync: !!body && /^\s*async\b/.test(body.text), isAbstract: !body || body.text.trim() === ';',
    line: line(sig), endLine: (body ?? sig).endPosition.row + 1, body,
    calls: [], indexReads: [], tries: [], locals: [], props: new Set(), statusGuard: false, throws: false, indexAssignments: [], initializers: [],
  };
  if (body) analyseBody(m, body);
  return m;
}

function analyseBody(m: MethodFact, body: SyntaxNode) {
  m.calls = collectCalls(body);
  for (const sel of body.descendantsOfType('unconditional_assignable_selector').concat(body.descendantsOfType('conditional_assignable_selector'))) {
    if (!sel) continue;
    const id = named(sel).find((x) => x.type === 'identifier');
    if (id) m.props.add(id.text);
    const idx = named(sel).find((x) => x.type === 'index_selector');
    const lit = idx && named(idx).length === 1 && named(idx)[0].type === 'string_literal' ? named(idx)[0] : undefined;
    if (lit && !/\$/.test(lit.text)) {
      const holder = sel.parent?.type === 'selector' ? sel.parent.parent : sel.parent;
      const castNode = holder?.type === 'type_cast_expression' ? named(holder).find((x) => x.type === 'type_cast') : undefined;
      const target = holder ? kids(holder).slice(0, kids(holder).findIndex((k) => k.id === (sel.parent?.type === 'selector' ? sel.parent.id : sel.id))).map((k) => k.text).join('') : '';
      m.indexReads.push({ key: stripQuotes(lit.text), line: line(lit), target, nullableCast: !!castNode && /\?\s*$/.test(castNode.text), cast: castNode?.text.replace(/^as\s+/, '').replace(/\s+/g, '').replace(/,/g, ', ') });
    }
  }
  for (const id of body.descendantsOfType('identifier')) if (id && id.parent?.type === 'unconditional_assignable_selector') m.props.add(id.text);
  m.throws = body.descendantsOfType('throw_expression').length > 0 || body.descendantsOfType('rethrow_expression').length > 0;
  for (const ifs of body.descendantsOfType('if_statement')) {
    if (!ifs) continue;
    const cond = named(ifs)[0];
    if (cond && /statusCode/.test(cond.text) && ifs.descendantsOfType('throw_expression').length) m.statusGuard = true;
  }
  for (const t of body.descendantsOfType('try_statement')) {
    if (!t) continue;
    const parts = kids(t);
    const tryBlock = parts.find((x) => x.type === 'block');
    const catches: string[] = [];
    let catchAll = false;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.type === 'type_identifier' && parts[i - 1]?.type !== 'catch_clause') catches.push(p.text);
      if (p.type === 'catch_clause' && parts[i - 1]?.type !== 'type_identifier') catchAll = true;
    }
    if (catchAll) catches.push('*');
    const catchBlocks = parts.filter((x) => x.type === 'block' && x.id !== tryBlock?.id);
    const inBlocks = (c: CallFact, blocks: SyntaxNode[]) => blocks.some((b) => c.node.startIndex >= b.startIndex && c.node.endIndex <= b.endIndex);
    m.tries.push({
      line: line(t), catches,
      tryCalls: tryBlock ? m.calls.filter((c) => inBlocks(c, [tryBlock])) : [],
      catchCalls: m.calls.filter((c) => inBlocks(c, catchBlocks)),
    });
  }
  for (const d of body.descendantsOfType('initialized_variable_definition')) {
    if (!d) continue;
    const parts = named(d);
    const id = parts.find((x) => x.type === 'identifier');
    if (!id) continue;
    const t = typeText(kids(d).slice(0, kids(d).indexOf(id)).filter((x) => TYPE_NODE.has(x.type)));
    m.locals.push({ name: id.text, type: t, init: parts.slice(parts.indexOf(id) + 1), line: line(d) });
  }
  for (const a of body.descendantsOfType('assignment_expression')) {
    if (!a) continue;
    const parts = named(a);
    const lhs = parts[0];
    if (lhs?.type !== 'assignable_expression') continue;
    const lk = named(lhs);
    const last = lk[lk.length - 1];
    const idx = last?.type === 'unconditional_assignable_selector' ? named(last).find((x) => x.type === 'index_selector') : undefined;
    const lit = idx ? named(idx)[0] : undefined;
    if (lit?.type === 'string_literal') m.indexAssignments.push({ target: lk.slice(0, -1).map((x) => x.text).join(''), key: stripQuotes(lit.text), value: parts.slice(1).filter((x) => x.type !== 'assignment_operator'), line: line(a) });
  }
}

// ------------------------------------------------------------------ calls

const PRIMARY = new Set(['identifier', 'this', 'super', 'type_identifier']);

interface Seg { name: string; typeArgs?: string[]; call?: boolean }

/** Walk a subtree and return all call expressions in source order. */
export function collectCalls(root: SyntaxNode): CallFact[] {
  const out: CallFact[] = [];
  const tries = root.descendantsOfType('try_statement').filter((x): x is SyntaxNode => !!x);
  const tryInfo = (n: SyntaxNode) => {
    let inTry = false, inCatch = false;
    let p: SyntaxNode | null = n.parent;
    let child: SyntaxNode = n;
    while (p) {
      if (p.type === 'try_statement') {
        const first = kids(p).find((x) => x.type === 'block');
        if (first && first.id === child.id) inTry = true; else if (child.type === 'block') inCatch = true;
      }
      child = p;
      p = p.parent;
    }
    return { inTry, inCatch };
  };
  void tries;
  const emit = (node: SyntaxNode, chain: Seg[], argPart: SyntaxNode | undefined, isCtor: boolean, extraArgs?: SyntaxNode[]) => {
    const segs = chain.filter((s) => s.name);
    const nameSeg = segs[segs.length - 1];
    if (!nameSeg) return;
    const recvSegs = segs.slice(0, -1);
    const typeArgs = argPart ? typeArgsOf(argPart) : [];
    const args = extraArgs ? extraArgs.map((n) => ({ nodes: [n], text: n.text })) : argPart ? argsOf(argPart) : [];
    const recvLast = recvSegs[recvSegs.length - 1];
    const ti = tryInfo(node);
    out.push({
      callee: segs.map((s) => s.name + (s.call && s !== nameSeg ? '()' : '')).join('.'),
      name: nameSeg.name,
      receiver: recvSegs.length ? recvSegs.map((s) => s.name + (s.call ? '()' : '')).join('.') : undefined,
      receiverTypeArg: recvLast?.call ? recvLast.typeArgs?.[0] : undefined,
      typeArgs, args, line: line(node), col: col(node), ...ti,
      isConstructor: isCtor || (recvSegs.length === 0 && /^[A-Z]/.test(nameSeg.name)),
      node,
    });
  };

  const visit = (n: SyntaxNode) => {
    // grammar quirk: `a.b<T>(x)` parses as `(a.b < T) > (x)`
    if (n.type === 'relational_expression') {
      const parts = kids(n);
      const inner = parts[0];
      if (parts.length === 3 && inner?.type === 'relational_expression' && parts[1].text === '>' && parts[2].type === 'parenthesized_expression') {
        const ip = kids(inner);
        if (ip.length >= 3 && ip[ip.length - 2].text === '<' && /^(identifier|type_identifier)$/.test(ip[ip.length - 1].type)) {
          const chain = chainOf(ip.slice(0, -2));
          if (chain) {
            const before = out.length;
            emitGeneric(n, chain, ip[ip.length - 1].text, named(parts[2]));
            void before;
            for (const c of named(parts[2])) visit(c);
            return;
          }
        }
      }
    }
    if (n.type === 'const_object_expression' || n.type === 'new_expression') {
      const t = named(n).find((x) => x.type === 'type_identifier');
      const argsNode = named(n).find((x) => x.type === 'arguments');
      if (t) {
        const ti = tryInfo(n);
        out.push({ callee: t.text, name: t.text, typeArgs: [], args: argsNode ? argsFromArguments(argsNode) : [], line: line(n), col: col(n), ...ti, isConstructor: true, node: n });
      }
    }
    let chain: Seg[] | null = null;
    let chainStart: SyntaxNode | null = null;
    for (const c of kids(n)) {
      if (PRIMARY.has(c.type)) { chain = [{ name: c.text }]; chainStart = c; continue; }
      if (c.type === 'selector' && chain) {
        const s = named(c)[0];
        if (s?.type === 'unconditional_assignable_selector' || s?.type === 'conditional_assignable_selector') {
          const id = named(s).find((x) => x.type === 'identifier');
          if (id) chain.push({ name: id.text });
          else chain.push({ name: '' , call: false });
        } else if (s?.type === 'argument_part') {
          emit(chainStart ?? c, chain, s, false);
          const last = chain[chain.length - 1];
          if (last) { last.call = true; last.typeArgs = typeArgsOf(s); }
        }
        visitInside(c);
        continue;
      }
      if (c.type === 'cascade_section' && chain) {
        const base = chain.map((x) => ({ ...x }));
        const cs = kids(c);
        const sel = cs.find((x) => x.type === 'cascade_selector');
        const ap = cs.find((x) => x.type === 'argument_part');
        if (sel && ap) emit(c, [...base, { name: named(sel)[0]?.text ?? sel.text }], ap, false);
        visitInside(c);
        continue;
      }
      if (c.type === 'selector' || c.type === 'cascade_section') { visitInside(c); continue; }
      chain = null;
      visit(c);
    }
  };
  const emitGeneric = (node: SyntaxNode, chain: Seg[], typeArg: string, args: SyntaxNode[]) => {
    const segs = chain;
    const nameSeg = segs[segs.length - 1];
    const recvSegs = segs.slice(0, -1);
    const ti = tryInfo(node);
    out.push({
      callee: segs.map((s) => s.name).join('.'), name: nameSeg.name,
      receiver: recvSegs.length ? recvSegs.map((s) => s.name).join('.') : undefined,
      typeArgs: [typeArg], args: args.map((a) => ({ nodes: [a], text: a.text })), line: line(node), col: col(node), ...ti, isConstructor: false, node,
    });
  };
  const visitInside = (sel: SyntaxNode) => { for (const k of named(sel)) visit(k); };
  visit(root);
  out.sort((a, b) => a.node.startIndex - b.node.startIndex);
  return out;
}

function chainOf(nodes: SyntaxNode[]): Seg[] | null {
  if (!nodes.length || !PRIMARY.has(nodes[0].type)) return null;
  const chain: Seg[] = [{ name: nodes[0].text }];
  for (const n of nodes.slice(1)) {
    if (n.type !== 'selector') return null;
    const s = named(n)[0];
    const id = s && named(s).find((x) => x.type === 'identifier');
    if (!id) return null;
    chain.push({ name: id.text });
  }
  return chain;
}

function typeArgsOf(argPart: SyntaxNode): string[] {
  const ta = named(argPart).find((x) => x.type === 'type_arguments');
  return ta ? named(ta).map((x) => x.text) : [];
}

function argsOf(argPart: SyntaxNode): ArgFact[] {
  const a = named(argPart).find((x) => x.type === 'arguments');
  return a ? argsFromArguments(a) : [];
}

function argsFromArguments(a: SyntaxNode): ArgFact[] {
  const out: ArgFact[] = [];
  for (const arg of named(a)) {
    if (arg.type === 'named_argument') {
      const parts = named(arg);
      const label = parts.find((x) => x.type === 'label');
      const id = label ? named(label)[0] : undefined;
      out.push({
        name: id?.text, nodes: parts.filter((x) => x.type !== 'label'), text: arg.text,
        ...(id ? { labelAt: { line: line(id), col: col(id), endCol: col(id) + id.text.length } } : {}),
      });
    } else if (arg.type === 'argument') {
      out.push({ nodes: named(arg), text: arg.text });
    }
  }
  return out;
}

/** Helpers used by checks and the simulator. */
export function findClass(f: FileFacts, name: string): ClassFact | undefined {
  return f.classes.find((c) => c.name === name);
}
export function findMethod(c: ClassFact | undefined, name: string): MethodFact | undefined {
  return c?.methods.find((m) => m.name === name);
}
export function baseType(t: string | undefined): string | undefined {
  if (!t) return undefined;
  const noNull = t.replace(/\?$/, '');
  const m = /^(?:[a-z_]\w*\.)?([A-Za-z_]\w*)/.exec(noNull);
  return m ? m[1] : noNull;
}

/** Analyse a lambda `(a, b) { ... }` / `() => x` like a method. */
export function analyseLambda(fn: SyntaxNode): MethodFact {
  const body = named(fn).find((x) => x.type === 'function_expression_body');
  const m = buildMethod(fn, body, 'function');
  m.isAsync = /\)\s*async\b/.test(fn.text);
  return m;
}
