import { Parser, Language, type Node, type Tree } from 'web-tree-sitter';

export type SyntaxNode = Node;
export type { Tree };

export interface DartParserOptions {
  /** URL or path of web-tree-sitter's `tree-sitter.wasm`. Omit to let web-tree-sitter locate it. */
  runtimeWasm?: string;
  /** URL, path or bytes of `tree-sitter-dart.wasm`. */
  dartWasm: string | Uint8Array;
}

export interface Diagnostic {
  file: string;
  line: number; // 1-based
  col: number; // 1-based
  endLine?: number;
  endCol?: number;
  severity: 'error' | 'warning' | 'info';
  /** Text as the Dart tools print it (English, like the real SDK). */
  message: string;
  code?: string;
  /** Compiler-style lines for the console (`flutter run` output). */
  compilerText?: string[];
}

export interface ParsedFile {
  path: string;
  source: string;
  tree: Tree;
  root: SyntaxNode;
  syntaxErrors: Diagnostic[];
}

export interface DartParser {
  parse(path: string, source: string): ParsedFile;
}

let initPromise: Promise<void> | null = null;

export async function createDartParser(opts: DartParserOptions): Promise<DartParser> {
  if (!initPromise) {
    initPromise = Parser.init(
      opts.runtimeWasm
        ? { locateFile: (name: string) => (name.endsWith('.wasm') ? opts.runtimeWasm! : name) }
        : undefined,
    );
  }
  await initPromise;
  const language = await Language.load(opts.dartWasm);
  const parser = new Parser();
  parser.setLanguage(language);
  const cache = new Map<string, ParsedFile>();

  return {
    parse(path, source) {
      const key = path + '\u0000' + source;
      const hit = cache.get(key);
      if (hit) return hit;
      const tree = parser.parse(source);
      if (!tree) throw new Error('tree-sitter failed to parse ' + path);
      const parsed: ParsedFile = { path, source, tree, root: tree.rootNode, syntaxErrors: collectSyntaxErrors(path, tree.rootNode) };
      if (cache.size > 400) cache.clear();
      cache.set(key, parsed);
      return parsed;
    },
  };
}

function collectSyntaxErrors(path: string, root: SyntaxNode): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (!root.hasError) return out;
  const walk = (n: SyntaxNode) => {
    if (n.isMissing) {
      const p = n.startPosition;
      out.push({
        file: path, line: p.row + 1, col: Math.max(1, p.column), severity: 'error', code: 'expected_token',
        message: `Expected '${n.type}' after this.`,
      });
      return;
    }
    if (n.type === 'ERROR') {
      const p = n.startPosition;
      const e = n.endPosition;
      const first = n.text.trim().split(/\s+/)[0] ?? '';
      out.push({
        file: path, line: p.row + 1, col: p.column + 1, endLine: e.row + 1, endCol: e.column + 1, severity: 'error', code: 'syntax_error',
        message: first ? `Unexpected text '${first.slice(0, 30)}'. Check the syntax around here (missing ';', ')' or '}'?).` : 'Syntax error.',
      });
      return; // one diagnostic per error region
    }
    if (!n.hasError) return;
    for (const c of n.children) if (c) walk(c);
  };
  walk(root);
  return out.slice(0, 20);
}
