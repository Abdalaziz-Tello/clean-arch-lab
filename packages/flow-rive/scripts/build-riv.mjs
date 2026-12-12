#!/usr/bin/env node
// Builds labs/flutter-clean-arch/flow/flow.riv from its Rive source (labs/flutter-clean-arch/flow/rive/).
//   node scripts/build-riv.mjs          rive --publish, then copy build/flow.riv next to the source folder
//   node scripts/build-riv.mjs --rev    also export flow.rev (opens in the Rive editor)
// Needs the Rive CLI (`brew install rive-cli`) signed in (`rive login`). Each --publish counts against the
// workspace's monthly CLI allowance, so author with `rive <dir> --verify` / `--screenshot` and publish once at the end.
import { execFileSync } from 'node:child_process';
import { copyFileSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const flowDir = resolve(here, '../../../labs/flutter-clean-arch/flow');
const src = resolve(flowDir, 'rive');
const withRev = process.argv.includes('--rev');

const run = (args) => execFileSync('rive', args, { cwd: src, stdio: 'inherit' });

run(['.', '--verify']);
run(['.', '--publish', ...(withRev ? ['--rev=build/flow.rev'] : [])]);
copyFileSync(resolve(src, 'build/flow.riv'), resolve(flowDir, 'flow.riv'));
console.log(`flow.riv: ${statSync(resolve(flowDir, 'flow.riv')).size} bytes`);
if (withRev) {
  copyFileSync(resolve(src, 'build/flow.rev'), resolve(flowDir, 'flow.rev'));
  console.log(`flow.rev: ${statSync(resolve(flowDir, 'flow.rev')).size} bytes`);
}
