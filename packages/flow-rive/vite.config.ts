// Library build: dist/index.js (ES module, Rive runtime bundled) plus the files it loads at runtime,
// copied beside it so `new URL(file, import.meta.url)` finds them from any host page.
import { copyFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const runtimeDir = dirname(require.resolve('@rive-app/canvas/package.json'));

const RUNTIME_FILES = [
  [resolve(runtimeDir, 'rive.wasm'), 'rive.wasm'],
  [resolve(runtimeDir, 'rive_fallback.wasm'), 'rive_fallback.wasm'],
  [resolve(here, '../../labs/flutter-clean-arch/flow/flow.riv'), 'flow.riv'],
] as const;

function copyRuntimeFiles(): Plugin {
  return {
    name: 'flow-rive:copy-runtime-files',
    apply: 'build',
    closeBundle() {
      const out = resolve(here, 'dist');
      mkdirSync(out, { recursive: true });
      for (const [from, to] of RUNTIME_FILES) copyFileSync(from, resolve(out, to));
    },
  };
}

export default defineConfig({
  build: {
    lib: { entry: resolve(here, 'src/index.ts'), formats: ['es'], fileName: () => 'index.js' },
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: true,
    target: 'es2020',
  },
  plugins: [copyRuntimeFiles()],
});
