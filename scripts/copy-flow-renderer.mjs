// Copies the Rive FlowRenderer build (packages/flow-rive/dist) into the lab, at the path lab.json's
// "flowRenderer" names (flow/renderer/index.js). The renderer loads flow.riv and the wasm files next to itself.
import { cpSync, existsSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'packages/flow-rive/dist');
const out = path.join(root, 'labs/flutter-clean-arch/flow/renderer');
if (!existsSync(path.join(dist, 'index.js'))) {
  console.error('flow-rive is not built: run npm run build -w @arch-lab/flow-rive');
  process.exit(1);
}
rmSync(out, { recursive: true, force: true });
cpSync(dist, out, { recursive: true, filter: (p) => !p.endsWith('.map') });
console.log(`flow renderer copied to ${path.relative(root, out)}`);
