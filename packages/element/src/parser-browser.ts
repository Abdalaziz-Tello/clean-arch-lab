import { createDartParser, type DartParser } from '@arch-lab/core';
import runtimeWasm from 'web-tree-sitter/tree-sitter.wasm?url';
import dartWasm from '@arch-lab/core/grammars/tree-sitter-dart.wasm?url';

let p: Promise<DartParser> | null = null;
/** The Dart parser (web-tree-sitter + tree-sitter-dart WASM), loaded once per page. */
export function browserParser(): Promise<DartParser> {
  p ??= createDartParser({ runtimeWasm, dartWasm });
  return p;
}
