import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';

/**
 * Jot on the phone (see plans/web-app.md): the same app code, built from phone/index.html with a space in
 * Dropbox as its folder. `npm run dev:phone` serves it on :5183 (and on your Wi-Fi address, for a phone);
 * `npm run build:phone` builds it into dist-phone/ for static hosting.
 *
 * In development the app talks to a stand-in for Dropbox (below) instead of the real one, backed by a folder
 * on this Mac that plays the part of Dropbox/Apps/Jot: dev-dropbox/ (or $JOT_DROPBOX_DIR), one folder per space.
 * Edit files there to play the Mac's part. Set VITE_DROPBOX_REAL=1 (and VITE_DROPBOX_APP_KEY) to use real Dropbox.
 */
export default defineConfig({
  root: resolve(__dirname, 'phone'),
  envDir: __dirname,
  plugins: [react(), dropboxStandIn()],
  // phone/index.html loads ../src/mobile/main.tsx, which the dev server asks for as /src/…: that's the app's src/.
  resolve: { alias: [{ find: /^\/src\//, replacement: resolve(__dirname, 'src') + '/' }] },
  define: { 'import.meta.env.VITE_JOT_CLOUD': JSON.stringify('1') },
  build: { outDir: resolve(__dirname, 'dist-phone'), emptyOutDir: true },
  server: { port: 5183, strictPort: true, host: true, fs: { allow: [__dirname] } },
});

/**
 * Just enough of Dropbox's API for Jot, the way Dropbox answers: sign-in, list_folder (+ continue, with
 * cursors), download, upload (add, or update naming the revision, refused on a clash), delete_v2,
 * get_temporary_link. Revisions are content hashes. Not a full or exact copy: the real one is the test.
 */
function dropboxStandIn(): Plugin {
  const root = resolve(process.env.JOT_DROPBOX_DIR || join(__dirname, 'dev-dropbox'));
  type Item = { display: string; rev: string | null }; // rev null: a folder
  const snapshots = new Map<string, Map<string, Item>>();
  const rev = (b: Buffer) => createHash('sha1').update(b).digest('hex').slice(0, 16);
  const disk = (p: string) => join(root, ...p.split('/').filter(Boolean));
  const safe = (p: string) => {
    if (typeof p !== 'string' || (p && !p.startsWith('/')) || p.split('/').some((x) => x === '..' || x === '.')) throw new Error('bad path');
    return p.replace(/\/+$/, '');
  };
  const walk = (dir: string, recursive: boolean): Map<string, Item> => {
    const out = new Map<string, Item>();
    const go = (d: string) => {
      if (!existsSync(disk(d))) return;
      for (const name of readdirSync(disk(d))) {
        if (name === '.DS_Store') continue;
        const p = `${d}/${name}`;
        const dirish = statSync(disk(p)).isDirectory();
        out.set(p.toLowerCase(), { display: p, rev: dirish ? null : rev(readFileSync(disk(p))) });
        if (dirish && recursive) go(p);
      }
    };
    go(dir);
    return out;
  };
  /** Headers are ASCII: Dropbox writes other characters as \uXXXX. */
  const ascii = (v: unknown) => JSON.stringify(v).replace(/[\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
  const entry = (i: Item) => (i.rev === null ? { '.tag': 'folder', path_display: i.display, path_lower: i.display.toLowerCase() } : { '.tag': 'file', path_display: i.display, path_lower: i.display.toLowerCase(), rev: i.rev });
  const keep = (path: string, recursive: boolean, items: Map<string, Item>) => {
    const id = `${snapshots.size + 1}`;
    snapshots.set(id, items);
    return Buffer.from(JSON.stringify({ path, recursive, id })).toString('base64');
  };

  return {
    name: 'dropbox-stand-in',
    apply: 'serve',
    configureServer(server) {
      mkdirSync(root, { recursive: true });
      server.middlewares.use('/__dropbox', (req, res) => {
        const url = new URL(req.url ?? '/', 'http://x');
        const send = (status: number, body: unknown, headers: Record<string, string> = {}) => {
          res.statusCode = status;
          for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
          if (Buffer.isBuffer(body)) return res.end(body);
          res.setHeader('content-type', 'application/json');
          res.end(JSON.stringify(body));
        };
        const refuse = (summary: string) => send(409, { error_summary: summary, error: { '.tag': summary.split('/')[0] } });
        if (url.pathname === '/authorize') {
          const back = new URL(url.searchParams.get('redirect_uri')!);
          back.searchParams.set('code', 'stand-in');
          back.searchParams.set('state', url.searchParams.get('state') ?? '');
          res.statusCode = 302;
          res.setHeader('location', back.toString());
          return res.end();
        }
        if (url.pathname === '/raw') return send(200, readFileSync(disk(safe(url.searchParams.get('path') ?? ''))));
        const chunks: Buffer[] = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
          try {
            const body = Buffer.concat(chunks);
            const op = url.pathname.replace(/^\/(api|content)\/(2\/)?/, '');
            if (op === 'oauth2/token') return send(200, { access_token: 'stand-in', expires_in: 14400, refresh_token: 'stand-in', token_type: 'bearer' });
            if (req.headers.authorization !== 'Bearer stand-in') return send(401, { error_summary: 'expired_access_token/' });
            const arg = req.headers['dropbox-api-arg'] ? JSON.parse(String(req.headers['dropbox-api-arg'])) : body.length ? JSON.parse(body.toString('utf8')) : {};
            if (op === 'files/list_folder') {
              const path = safe(arg.path);
              if (path && !existsSync(disk(path))) return refuse('path/not_found/');
              const items = walk(path, !!arg.recursive);
              return send(200, { entries: [...items.values()].map(entry), cursor: keep(path, !!arg.recursive, items), has_more: false });
            }
            if (op === 'files/list_folder/continue') {
              let c: { path: string; recursive: boolean; id: string };
              try {
                c = JSON.parse(Buffer.from(arg.cursor, 'base64').toString('utf8'));
              } catch {
                return refuse('reset/');
              }
              const before = snapshots.get(c.id);
              if (!before) return refuse('reset/');
              const now = walk(c.path, c.recursive);
              const entries: unknown[] = [];
              for (const [k, i] of before) if (!now.has(k)) entries.push({ '.tag': 'deleted', path_display: i.display, path_lower: k });
              for (const [k, i] of now) if (before.get(k)?.rev !== i.rev || !before.has(k)) entries.push(entry(i));
              return send(200, { entries, cursor: keep(c.path, c.recursive, now), has_more: false });
            }
            if (op === 'files/download') {
              const p = safe(arg.path);
              if (!existsSync(disk(p)) || statSync(disk(p)).isDirectory()) return refuse('path/not_found/');
              const b = readFileSync(disk(p));
              return send(200, b, { 'Dropbox-API-Result': ascii({ path_display: p, rev: rev(b) }), 'content-type': 'application/octet-stream' });
            }
            if (op === 'files/upload') {
              const p = safe(arg.path);
              const had = existsSync(disk(p)) ? readFileSync(disk(p)) : null;
              const mode = typeof arg.mode === 'string' ? arg.mode : arg.mode?.['.tag'];
              if (mode === 'update' && (!had || rev(had) !== arg.mode.update)) return refuse('path/conflict/file/');
              if (mode === 'add' && had && !had.equals(body)) return refuse('path/conflict/file/');
              mkdirSync(dirname(disk(p)), { recursive: true });
              writeFileSync(disk(p), body);
              return send(200, { '.tag': 'file', path_display: p, rev: rev(body) });
            }
            if (op === 'files/delete_v2') {
              const p = safe(arg.path);
              if (!existsSync(disk(p))) return refuse('path_lookup/not_found/');
              if (arg.parent_rev && rev(readFileSync(disk(p))) !== arg.parent_rev) return refuse('path_write/conflict/');
              rmSync(disk(p), { recursive: true });
              return send(200, { metadata: { path_display: p } });
            }
            if (op === 'files/get_temporary_link') {
              const p = safe(arg.path);
              if (!existsSync(disk(p))) return refuse('path/not_found/');
              return send(200, { link: `/__dropbox/raw?path=${encodeURIComponent(p)}` });
            }
            send(400, { error_summary: `not in the stand-in: ${op}` });
          } catch (e) {
            send(400, { error_summary: String(e) });
          }
        });
      });
    },
  };
}
