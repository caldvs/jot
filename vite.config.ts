import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * In the browser (npm run dev), the same folder commands the Mac app gets from Rust, served at /__jot/*,
 * on jot/dev-folder (or $JOT_FOLDER). The dev Mac app uses that folder too, so both show the same data.
 */
function folderApi(): Plugin {
  const root = resolve(process.env.JOT_FOLDER || join(__dirname, 'dev-folder'));
  const walk = (dir: string, withJot: boolean, base = dir): [string, string][] =>
    !existsSync(dir)
      ? []
      : readdirSync(dir).flatMap((name): [string, string][] => {
          const full = join(dir, name);
          const rel = relative(base, full).split('\\').join('/');
          if (statSync(full).isDirectory()) {
            if (!name.startsWith('.')) return walk(full, withJot, base);
            if (withJot && rel === '.jot') return readdirSync(full).filter((f) => f.endsWith('.json')).map((f) => [`.jot/${f}`, readFileSync(join(full, f), 'utf8')]);
            return [];
          }
          return name.endsWith('.md') && !name.startsWith('.') ? [[rel, readFileSync(full, 'utf8')]] : [];
        });
  const safe = (rel: string) => {
    if (rel.split('/').some((p) => !p || p === '.' || p === '..') || !(rel.endsWith('.md') || (rel.startsWith('.jot/') && rel.endsWith('.json')))) throw new Error(`Not a Jot file: ${rel}`);
    return join(root, rel);
  };
  return {
    name: 'jot-folder-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__jot', (req, res) => {
        const send = (v: unknown) => {
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(v ?? null));
        };
        try {
          mkdirSync(root, { recursive: true });
          if (req.url === '/path') return send(root);
          if (req.url === '/read') return send(walk(root, true));
          if (req.url === '/reveal') return spawn('open', [root]), send(null);
          if (req.url === '/old') {
            const settings = join(process.env.HOME ?? '', 'Library/Application Support/app.todos.desktop/settings.json');
            const old = existsSync(settings) ? JSON.parse(readFileSync(settings, 'utf8')).vaultPath : null;
            return send(old && existsSync(old) ? [old, walk(old, false)] : null);
          }
          const q = new URL(req.url ?? '', 'http://x');
          const image = (rel: string | null) => {
            if (!rel || !rel.startsWith('attachments/') || rel.split('/').some((p) => !p || p === '..') || !/\.(png|jpe?g|gif|webp|heic|svg)$/i.test(rel)) throw new Error(`Not an image: ${rel}`);
            return join(root, rel);
          };
          if (q.pathname === '/image') {
            const ext = (q.searchParams.get('path') ?? '').split('.').pop()!.toLowerCase();
            res.setHeader('content-type', ext === 'svg' ? 'image/svg+xml' : `image/${ext === 'jpg' ? 'jpeg' : ext}`);
            return res.end(readFileSync(image(q.searchParams.get('path'))));
          }
          if ((q.pathname === '/save-image' || q.pathname === '/copy-in') && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              try {
                const j = JSON.parse(body);
                if (q.pathname === '/save-image') {
                  const path = image(j.path);
                  mkdirSync(dirname(path), { recursive: true });
                  writeFileSync(path, Buffer.from(j.data, 'base64'));
                } else {
                  for (const [from, to] of j.files as [string, string][]) {
                    const src = join(j.fromRoot, from);
                    const dest = image(to);
                    if (from.split('/').includes('..') || existsSync(dest) || !existsSync(src)) continue;
                    mkdirSync(dirname(dest), { recursive: true });
                    writeFileSync(dest, readFileSync(src));
                  }
                }
                send(null);
              } catch (e) {
                res.statusCode = 500;
                send(String(e));
              }
            });
            return;
          }
          if (req.url === '/write' && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              try {
                for (const [rel, text] of JSON.parse(body) as [string, string | null][]) {
                  const path = safe(rel);
                  if (text !== null) {
                    mkdirSync(dirname(path), { recursive: true });
                    const tmp = join(dirname(path), `.${rel.split('/').pop()}.jot-tmp`);
                    writeFileSync(tmp, text);
                    renameSync(tmp, path);
                  } else {
                    if (existsSync(path)) unlinkSync(path);
                    for (let d = dirname(path); d !== root && readdirSync(d).length === 0; d = dirname(d)) rmdirSync(d);
                  }
                }
                send(null);
              } catch (e) {
                res.statusCode = 500;
                send(String(e));
              }
            });
            return;
          }
          res.statusCode = 404;
          send(null);
        } catch (e) {
          res.statusCode = 500;
          send(String(e));
        }
      });
    },
  };
}

/**
 * Excalidraw's hand-drawn fonts (whiteboards), served from Jot itself at /excalidraw/fonts/… rather than from a CDN.
 * Not Xiaolai (Chinese/Japanese, 12 MB): Excalidraw fetches that from its CDN only if such text is typed.
 */
function excalidrawFonts(): Plugin {
  const from = join(__dirname, 'node_modules/@excalidraw/excalidraw/dist/prod/fonts');
  const files = (): string[] =>
    existsSync(from)
      ? readdirSync(from)
          .filter((f) => f !== 'Xiaolai')
          .flatMap((dir) => readdirSync(join(from, dir)).map((f) => `${dir}/${f}`))
      : [];
  return {
    name: 'excalidraw-fonts',
    configureServer(server) {
      server.middlewares.use('/excalidraw/fonts', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        if (!files().includes(rel)) return next();
        res.setHeader('content-type', 'font/woff2');
        res.end(readFileSync(join(from, rel)));
      });
    },
    generateBundle() {
      for (const rel of files()) this.emitFile({ type: 'asset', fileName: `excalidraw/fonts/${rel}`, source: readFileSync(join(from, rel)) });
    },
  };
}

export default defineConfig({ plugins: [react(), folderApi(), excalidrawFonts()], server: { port: 5181, strictPort: true, watch: { ignored: ['**/dev-folder/**', '**/src-tauri/**'] } } });
