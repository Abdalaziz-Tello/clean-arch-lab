/**
 * The element and the engine work with no flow diagram and no Rive: nothing in their sources may import
 * packages/flow-rive or @rive-app. The Rive renderer is only ever loaded at run time from lab.json's flowRenderer.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const sources = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(dir, e.name);
  return e.isDirectory() ? sources(p) : /\.(ts|js|mjs)$/.test(e.name) ? [p] : [];
});

describe('no Rive dependency', () => {
  for (const pkg of ['core', 'element']) {
    it(`packages/${pkg} does not import flow-rive or @rive-app`, () => {
      const bad = sources(path.join(root, pkg, 'src')).filter((f) => /from\s+['"][^'"]*(flow-rive|@rive-app)|import\(\s*['"][^'"]*(flow-rive|@rive-app)/.test(fs.readFileSync(f, 'utf8')));
      expect(bad).toEqual([]);
      const deps = JSON.parse(fs.readFileSync(path.join(root, pkg, 'package.json'), 'utf8'));
      expect(Object.keys({ ...deps.dependencies, ...deps.peerDependencies })).not.toContain('@arch-lab/flow-rive');
    });
  }
});
