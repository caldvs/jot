import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, rmdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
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
          // Files a note links to (files.rs in the Mac app): `~/…`, `/…` or from the Jot folder.
          const linked = (p: string | null) => {
            if (!p) throw new Error('No path');
            const full = p.startsWith('~/') ? join(homedir(), p.slice(2)) : p.startsWith('/') ? resolve(p) : resolve(root, p);
            return resolve(full);
          };
          const openable = (full: string) => {
            if (!existsSync(full)) throw new Error(`Can't find ${full}`);
            const ext = /\.([a-z0-9]+)$/i.exec(full)?.[1].toLowerCase() ?? '';
            if (statSync(full).isDirectory() ? !!ext : !OPENABLE.has(ext)) throw new Error('Jot only opens documents, pictures and folders from a note');
            return full;
          };
          if (q.pathname === '/open-file') return spawn('open', [openable(linked(q.searchParams.get('path')))]), send(null);
          if (q.pathname === '/reveal-file') return spawn('open', ['-R', linked(q.searchParams.get('path'))]), send(null);
          if (q.pathname === '/file-info') {
            const full = linked(q.searchParams.get('path'));
            const st = existsSync(full) ? statSync(full) : null;
            return send({ path: full, exists: !!st, dir: !!st?.isDirectory(), size: st?.size ?? 0, modified: st ? Math.round(st.mtimeMs) : 0 });
          }
          if (q.pathname === '/file-preview') {
            const full = openable(linked(q.searchParams.get('path')));
            const out = mkdtempSync(join(tmpdir(), 'jot-preview-'));
            try {
              execFileSync('qlmanage', ['-t', '-s', String(Math.min(800, Math.max(32, Number(q.searchParams.get('size')) || 240))), '-o', out, full], { stdio: 'ignore', timeout: 15000 });
              const png = readdirSync(out)[0];
              if (!png) return send(null);
              res.setHeader('content-type', 'image/png');
              return res.end(readFileSync(join(out, png)));
            } catch {
              return send(null);
            } finally {
              rmSync(out, { recursive: true, force: true });
            }
          }
          if (q.pathname === '/home') return send(homedir());
          if (q.pathname === '/save-attachment' && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              try {
                const j = JSON.parse(body) as { name: string; data: string };
                const name = j.name.replace(/[/:\u0000-\u001f]/g, '-').trim().replace(/^\.+/, '') || 'File';
                const dir = join(root, 'attachments');
                mkdirSync(dir, { recursive: true });
                const dot = name.lastIndexOf('.') > 0 ? name.lastIndexOf('.') : name.length;
                let file = name;
                for (let i = 2; existsSync(join(dir, file)); i++) file = `${name.slice(0, dot)} ${i}${name.slice(dot)}`;
                writeFileSync(join(dir, file), Buffer.from(j.data, 'base64'));
                send(`attachments/${file}`);
              } catch (e) {
                res.statusCode = 500;
                send(String(e));
              }
            });
            return;
          }
          if (req.url === '/bring-in' && req.method === 'POST') {
            let body = '';
            req.on('data', (c) => (body += c));
            req.on('end', () => {
              try {
                send(bringIn(root, JSON.parse(body)));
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

const PICTURE = /\.(png|jpe?g|gif|webp|heic|svg)$/i;
/** Kinds of file a note may open (OPENABLE in fileLinks.ts and files.rs): never apps or scripts. */
const OPENABLE = new Set('pdf doc docx pages odt rtf rtfd xls xlsx numbers ods csv tsv ppt pptx key odp txt json xml yaml yml log png jpg jpeg gif webp heic tif tiff svg mp3 m4a wav aiff aac mov mp4 m4v zip'.split(' '));
/** Folders not worth looking through for a picture by name. */
const SKIP = new Set(['node_modules', 'Library', 'target', 'dist']);

/**
 * The dev server's bring_in_images (lib.rs): copies pictures from outside attachments/ into it and says where each
 * landed. `name:` pictures are looked for by file name in the folder around the Jot folder, as Obsidian would.
 */
function bringIn(root: string, items: [string, string][]): (string | null)[] {
  let byName: Map<string, string[]> | null = null;
  const names = () => {
    if (byName) return byName;
    byName = new Map();
    const want = new Set(items.filter(([f]) => f.startsWith('name:')).map(([f]) => f.slice(5).split('/').pop()!));
    let left = 200_000;
    const look = (dir: string, depth: number) => {
      if (depth > 8) return;
      let list: string[] = [];
      try {
        list = readdirSync(dir).sort();
      } catch {
        return;
      }
      for (const name of list) {
        if (--left < 0) return;
        if (name.startsWith('.') || SKIP.has(name)) continue;
        const full = join(dir, name);
        let st;
        try {
          st = statSync(full);
        } catch {
          continue;
        }
        if (st.isDirectory()) full !== root && look(full, depth + 1);
        else if (want.has(name)) byName!.set(name, [...(byName!.get(name) ?? []), full]);
      }
    };
    look(root, -1);
    if (dirname(root) !== root) look(dirname(root), 0);
    return byName;
  };
  return items.map(([from, to]) => {
    if (!PICTURE.test(from) || !PICTURE.test(to) || !to.startsWith('attachments/') || to.split('/').some((p) => !p || p === '..')) return null;
    let src: string | undefined;
    if (from.startsWith('name:')) {
      const name = from.slice(5);
      src = names().get(name.split('/').pop()!)?.find((p) => p.split('\\').join('/').endsWith(`/${name}`));
    } else if (!from.startsWith('/')) src = join(root, from);
    if (!src || !existsSync(src) || !statSync(src).isFile()) return null;
    const bytes = readFileSync(src);
    // Already there (brought in before), or a different picture by that name: then the next free name.
    const dot = to.lastIndexOf('.');
    for (let n = 1; n < 100; n++) {
      const rel = n === 1 ? to : `${to.slice(0, dot)}-${n}${to.slice(dot)}`;
      const dest = join(root, rel);
      if (existsSync(dest)) {
        if (readFileSync(dest).equals(bytes)) return rel;
        continue;
      }
      mkdirSync(dirname(dest), { recursive: true });
      writeFileSync(dest, bytes);
      return rel;
    }
    return null;
  });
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
