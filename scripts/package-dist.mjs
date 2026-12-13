// Assembles the npm package's dist/: the <arch-lab> bundle (packages/element/dist) and, under dist/labs, the
// Flutter lab as a page serves it (no tests, wrong cases, solutions, fixtures or Rive sources).
// Run after `npm run build`; `npm run build:package` does both.
import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const element = path.join(root, 'packages/element/dist');
const out = path.join(root, 'dist');
if (!existsSync(path.join(element, 'arch-lab.js'))) {
  console.error('the element is not built: run npm run build');
  process.exit(1);
}
const skip = /\/(test|wrong|solutions|node_modules)(\/|$)|\/flow\/(rive|fixtures)(\/|$)|\/package\.json$|\.map$/;
rmSync(out, { recursive: true, force: true });
cpSync(element, out, { recursive: true, filter: (p) => !p.endsWith('.map') });
cpSync(path.join(root, 'labs/flutter-clean-arch'), path.join(out, 'labs/flutter-clean-arch'), {
  recursive: true,
  filter: (p) => !skip.test(p.replace(/\\/g, '/')),
});
console.log(`package dist assembled in ${path.relative(root, out)}`);
