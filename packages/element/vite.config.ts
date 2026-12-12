import { defineConfig, type Plugin } from 'vite';
import fs from 'node:fs';
import path from 'node:path';

const LABS = path.resolve(__dirname, '../../labs');

/** Serve ../../labs at /labs in dev, copy it into the demo build. */
function labsPlugin(): Plugin {
  return {
    name: 'arch-lab-labs',
    configureServer(server) {
      server.middlewares.use('/labs', (req, res, next) => {
        const file = path.join(LABS, decodeURIComponent((req.url ?? '').split('?')[0]));
        if (!file.startsWith(LABS) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return next();
        const type = file.endsWith('.json') ? 'application/json' : file.endsWith('.js') ? 'text/javascript' : file.endsWith('.wasm') ? 'application/wasm' : 'text/plain; charset=utf-8';
        res.setHeader('Content-Type', type);
        fs.createReadStream(file).pipe(res);
      });
    },
    writeBundle(opts) {
      const out = path.join(opts.dir ?? 'dist-demo', 'labs');
      const skip = /\/(test|wrong|solutions|node_modules)(\/|$)|\/flow\/rive(\/|$)/;
      const copy = (src: string, dst: string) => {
        for (const e of fs.readdirSync(src, { withFileTypes: true })) {
          const s = path.join(src, e.name), d = path.join(dst, e.name);
          if (skip.test(s.replace(/\\/g, '/'))) continue;
          if (e.isDirectory()) copy(s, d);
          else { fs.mkdirSync(path.dirname(d), { recursive: true }); fs.copyFileSync(s, d); }
        }
      };
      copy(LABS, out);
    },
  };
}

export default defineConfig(({ mode }) => mode === 'demo'
  ? {
      root: __dirname,
      base: './',
      plugins: [labsPlugin()],
      build: { outDir: 'dist-demo', rollupOptions: { input: path.resolve(__dirname, 'index.html') } },
      worker: { format: 'es' },
    }
  : mode === 'lib'
    ? {
        // Relative base: the editor worker is loaded next to arch-lab.js wherever the bundle is hosted.
        base: './',
        build: {
          lib: { entry: path.resolve(__dirname, 'src/index.ts'), formats: ['es'], fileName: () => 'arch-lab.js' },
          outDir: 'dist',
          minify: 'esbuild',
        },
        worker: { format: 'es' },
      }
    : {
        root: __dirname,
        plugins: [labsPlugin()],
        server: { port: 5178, fs: { allow: [path.resolve(__dirname, '../..')] } },
        worker: { format: 'es' },
        optimizeDeps: { exclude: ['web-tree-sitter'] },
      });
