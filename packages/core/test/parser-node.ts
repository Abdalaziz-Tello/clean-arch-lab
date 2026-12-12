import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDartParser, type DartParser } from '../src/parser';

const here = path.dirname(fileURLToPath(import.meta.url));
let p: Promise<DartParser> | null = null;
export function nodeParser(): Promise<DartParser> {
  const require = createRequire(import.meta.url);
  const runtime = path.join(path.dirname(require.resolve('web-tree-sitter')), 'tree-sitter.wasm');
  p ??= createDartParser({ runtimeWasm: runtime, dartWasm: path.join(here, '../grammars/tree-sitter-dart.wasm') });
  return p;
}
