import type { SyntaxNode } from './parser';
import type { ClassFact, FileFacts, MethodFact } from './facts';
import { stripQuotes } from './facts';
import type { Project } from './project';

export const UNKNOWN = Symbol('unknown');
export type Val = string | number | boolean | null | Val[] | { [k: string]: Val } | typeof UNKNOWN | JsonMarker;
export interface JsonMarker { __json: Val }

export interface EvalScope {
  project: Project;
  file: FileFacts;
  cls?: ClassFact;
  method?: MethodFact;
  /** Values for method parameters, by parameter name. */
  inputs: Record<string, string>;
  /** Extra bindings (simulator). */
  vars?: Record<string, Val>;
  /** Fixed clock for DateTime.now(). */
  now?: string;
}

const named = (n: SyntaxNode) => n.namedChildren.filter((c): c is SyntaxNode => !!c);
const kids = (n: SyntaxNode) => n.children.filter((c): c is SyntaxNode => !!c);

export const isJson = (v: Val): v is JsonMarker => !!v && typeof v === 'object' && !Array.isArray(v) && '__json' in (v as object);
export const isUnknown = (v: Val): boolean => v === UNKNOWN || (typeof v === 'string' && v.includes('\u0000?'));

/** Evaluate an expression (a node or a primary + selectors sequence) to a constant value when possible. */
export function evalNodes(nodes: SyntaxNode[], scope: EvalScope, depth = 0): Val {
  if (depth > 12 || nodes.length === 0) return UNKNOWN;
  if (nodes.length === 1) return evalNode(nodes[0], scope, depth);
  // primary + selectors
  const [first, ...sels] = nodes;
  const chain: string[] = [first.text];
  let value: Val = UNKNOWN;
  let valueKnown = false;
  for (let i = 0; i < sels.length; i++) {
    const sel = sels[i];
    const s = named(sel)[0];
    if (!s) return UNKNOWN;
    if (s.type === 'unconditional_assignable_selector' || s.type === 'conditional_assignable_selector') {
      const id = named(s).find((x) => x.type === 'identifier');
      if (id) chain.push(id.text);
      continue;
    }
    if (s.type === 'argument_part') {
      const args = named(named(s).find((x) => x.type === 'arguments') ?? s).filter((a) => a.type === 'argument' || a.type === 'named_argument');
      const argv = (k: number) => (args[k] ? evalNodes(named(args[k]).filter((x) => x.type !== 'label'), scope, depth + 1) : UNKNOWN);
      const callee = chain.join('.');
      const name = chain[chain.length - 1];
      if (callee === 'Uri.parse' || callee === 'Uri.tryParse') { value = argv(0); valueKnown = true; }
      else if (callee === 'jsonEncode' || callee === 'json.encode') { value = { __json: argv(0) }; valueKnown = true; }
      else if (/DateTime\.now$/.test(callee)) { value = scope.now ?? '2026-12-11T09:00:00.000'; valueKnown = true; }
      else if (valueKnown || chain.length > 1) {
        const base: Val = valueKnown ? value : evalPath(chain.slice(0, -1), scope, depth);
        if (typeof base === 'string' && ['trim', 'toString', 'toIso8601String', 'toLowerCase'].includes(name)) { value = name === 'trim' ? base.trim() : name === 'toLowerCase' ? base.toLowerCase() : base; valueKnown = true; }
        else return UNKNOWN;
      } else return UNKNOWN;
      chain.length = 0;
      chain.push('<value>');
      continue;
    }
    return UNKNOWN;
  }
  if (valueKnown && chain.length === 1) return value;
  if (valueKnown) return UNKNOWN;
  return evalPath(chain, scope, depth);
}

function evalNode(n: SyntaxNode, scope: EvalScope, depth: number): Val {
  switch (n.type) {
    case 'string_literal': return evalString(n, scope, depth);
    case 'decimal_integer_literal': return Number(n.text);
    case 'true': return true;
    case 'false': return false;
    case 'null_literal': return null;
    case 'identifier': return lookup(n.text, scope, depth);
    case 'parenthesized_expression':
    case 'unary_expression':
    case 'await_expression':
    case 'argument':
    case 'named_argument': {
      const parts = named(n).filter((x) => x.type !== 'label');
      return evalNodes(parts, scope, depth + 1);
    }
    case 'type_cast_expression': {
      const parts = named(n).filter((x) => x.type !== 'type_cast');
      return evalNodes(parts, scope, depth + 1);
    }
    case 'additive_expression': {
      const groups = splitBy(kids(n), (k) => k.type === 'additive_operator');
      let acc = '';
      for (const g of groups) {
        const v = evalNodes(g.filter((x) => x.isNamed), scope, depth + 1);
        if (typeof v !== 'string' && typeof v !== 'number') return UNKNOWN;
        acc += String(v);
      }
      return acc;
    }
    case 'if_null_expression': {
      const groups = splitBy(kids(n), (k) => k.text === '??');
      const left = evalNodes(groups[0].filter((x) => x.isNamed), scope, depth + 1);
      if (left !== null && left !== UNKNOWN) return left;
      return groups[1] ? evalNodes(groups[1].filter((x) => x.isNamed), scope, depth + 1) : UNKNOWN;
    }
    case 'set_or_map_literal': {
      const pairs = named(n).filter((x) => x.type === 'pair');
      if (!pairs.length && named(n).length) return UNKNOWN; // set literal
      const out: Record<string, Val> = {};
      for (const p of pairs) {
        const [k, ...v] = named(p);
        const key = evalNode(k, scope, depth + 1);
        if (typeof key !== 'string') return UNKNOWN;
        out[key] = evalNodes(v, scope, depth + 1);
      }
      return out;
    }
    case 'list_literal': return named(n).map((x) => evalNode(x, scope, depth + 1));
    default: {
      const parts = named(n);
      if (parts.length && parts[0].type === 'identifier') return evalNodes(parts, scope, depth + 1);
      return UNKNOWN;
    }
  }
}

function splitBy(arr: SyntaxNode[], pred: (n: SyntaxNode) => boolean): SyntaxNode[][] {
  const out: SyntaxNode[][] = [[]];
  for (const a of arr) { if (pred(a)) out.push([]); else out[out.length - 1].push(a); }
  return out;
}

export function evalString(lit: SyntaxNode, scope: EvalScope, depth = 0): Val {
  const subs = lit.descendantsOfType('template_substitution').filter((x): x is SyntaxNode => !!x);
  const raw = lit.text;
  let out = '';
  let pos = 0;
  for (const s of subs) {
    const a = s.startIndex - lit.startIndex;
    out += raw.slice(pos, a);
    const parts = named(s);
    let v: Val;
    if (parts.length === 1 && parts[0].type === 'identifier_dollar_escaped') v = lookup(parts[0].text.replace(/^\$/, ''), scope, depth + 1);
    else v = evalNodes(parts, scope, depth + 1);
    if (v === UNKNOWN || (typeof v === 'object' && v !== null)) return UNKNOWN;
    out += String(v);
    pos = s.endIndex - lit.startIndex;
  }
  out += raw.slice(pos);
  // concatenated adjacent literals: 'a' 'b'
  const pieces = out.match(/('''[\s\S]*?'''|"""[\s\S]*?"""|r?'(?:[^'\\]|\\.)*'|r?"(?:[^"\\]|\\.)*")/g);
  if (!pieces) return stripQuotes(out);
  return pieces.map((p) => stripQuotes(p).replace(/\\(['"$\\])/g, '$1')).join('');
}

function evalPath(chain: string[], scope: EvalScope, depth: number): Val {
  if (chain.length === 1) return lookup(chain[0], scope, depth);
  const [head, ...rest] = chain;
  if (head === 'this' && rest.length === 1) return lookup(rest[0], scope, depth);
  if (head === 'widget') return UNKNOWN;
  // static member of a project class: ApiConfig.baseUrl
  if (/^[A-Z]/.test(head) && rest.length === 1) {
    const hit = scope.project.classByName(head);
    if (hit) {
      const f = hit.cls.fields.find((x) => x.name === rest[0] && x.isStatic);
      if (f?.init) return evalNodes(f.init, { ...scope, file: hit.file, cls: hit.cls, method: undefined, inputs: {} }, depth + 1);
    }
    return UNKNOWN;
  }
  // property of a value: e.g. event.email -> inputs.email
  const last = rest[rest.length - 1];
  if (scope.inputs[last] != null) return scope.inputs[last];
  return UNKNOWN;
}

function lookup(name: string, scope: EvalScope, depth: number): Val {
  if (scope.vars && name in scope.vars) return scope.vars[name];
  const m = scope.method;
  if (m) {
    const p = m.params.find((x) => x.name === name);
    if (p) return scope.inputs[name] ?? UNKNOWN;
    const l = m.locals.find((x) => x.name === name);
    if (l?.init) return evalNodes(l.init, scope, depth + 1);
  }
  if (scope.cls) {
    const f = scope.cls.fields.find((x) => x.name === name);
    if (f?.init) return evalNodes(f.init, { ...scope, method: undefined }, depth + 1);
    if (f) return UNKNOWN;
  }
  const top = scope.file.topLevel.find((x) => x.name === name) ?? scope.project.topLevelByName(name)?.field;
  if (top?.init) {
    const owner = scope.file.topLevel.includes(top) ? scope.file : scope.project.topLevelByName(name)!.file;
    return evalNodes(top.init, { ...scope, file: owner, cls: undefined, method: undefined }, depth + 1);
  }
  if (scope.inputs[name] != null) return scope.inputs[name];
  return UNKNOWN;
}

export function toJsonValue(v: Val): unknown {
  if (v === UNKNOWN) return '<?>';
  if (isJson(v)) return toJsonValue(v.__json);
  if (Array.isArray(v)) return v.map(toJsonValue);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJsonValue(x as Val)]));
  return v;
}
