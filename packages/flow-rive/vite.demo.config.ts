// `npm run demo -w @arch-lab/flow-rive`: builds dist/, then serves demo/ (open /demo/).
import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  root: __dirname,
  server: { port: 5181, open: '/demo/', fs: { allow: [resolve(__dirname, '../..')] } },
  // the dev server does not watch its own outDir; keep it off dist/ so a rebuilt bundle is picked up
  build: { outDir: 'demo-dist' },
});
