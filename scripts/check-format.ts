// Round-trips data through the folder format, and imports a folder from the old Todos app.
//   npm run check:format [path to an old Todos folder]
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fromFiles, toFiles } from '../src/format';
import { importOld, mergeImport } from '../src/importTodos';

const walk = (root: string, dir = root): { path: string; text: string }[] =>
  readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (name.startsWith('.')) return [];
    return statSync(full).isDirectory() ? walk(root, full) : name.endsWith('.md') ? [{ path: relative(root, full), text: readFileSync(full, 'utf8') }] : [];
  });

const old = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? `${process.env.HOME}/Developer/todos/demo-notes`;
const imported = importOld(walk(old));
const { data } = mergeImport({ todos: [], notes: [], people: [], trash: [] }, imported, old);
// A started (In Progress) to-do round-trips as `- [/]`.
data.todos.push({ id: 'started1', title: 'Started one #work', done: false, createdAt: Date.parse('2026-11-20T10:00:00'), startedAt: Date.parse('2026-11-24T09:30:00') });

const files = toFiles(data);
const back = fromFiles(files);
const again = toFiles(back);
let ok = true;
for (const [p, t] of files) if (again.get(p) !== t) { ok = false; console.log('DIFFERS', p, '\n', t, '\n---\n', again.get(p)); }
if (again.size !== files.size) { ok = false; console.log('file count', files.size, again.size); }
// Files keep times to the second.
const norm = (d: typeof data) =>
  JSON.stringify({ ...d, notes: [...d.notes].sort((a, b) => a.id.localeCompare(b.id)) }, (k, v) =>
    /At$/.test(k) && typeof v === 'number'
      ? Math.floor(v / 1000)
      : v && typeof v === 'object' && !Array.isArray(v)
        ? Object.fromEntries(Object.keys(v).sort().filter((x) => v[x] !== undefined).map((x) => [x, v[x]]))
        : v,
  );
if (norm(back) !== norm(data)) {
  ok = false;
  const A = JSON.parse(norm(data)), B = JSON.parse(norm(back));
  const diff = (a: any, b: any, at: string): void => {
    if (JSON.stringify(a) === JSON.stringify(b)) return;
    if (a && b && typeof a === 'object' && typeof b === 'object') { for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) diff(a[k], b[k], `${at}.${k}`); return; }
    console.log('DATA DIFFERS at', at, JSON.stringify(a)?.slice(0, 120), '→', JSON.stringify(b)?.slice(0, 120));
  };
  diff(A, B, 'data');
}

// A recurring note from before templates were dropped: its "template:" key isn't Jot's any more, so it's kept as it was.
{
  const head = '---\nid: r1\ncreated: 2026-11-01T09:00:00\nupdated: 2026-11-01T09:00:00\ntemplate: retro\n---\n# Weekly retro\n';
  const old = new Map([['recurring/Weekly retro/_recurring.md', head], ['recurring/Weekly retro/2026-11-02.md', '---\nid: e1\ncreated: 2026-11-02T09:00:00\n---\nWent well.\n']]);
  const kept = toFiles(fromFiles(old)).get('recurring/Weekly retro/_recurring.md') ?? '';
  const has = /^template: retro$/m.test(kept);
  if (!has) { ok = false; console.log('DIFFERS: an old template: key was dropped\n', kept); }
  console.log(`old template: key ${has ? 'kept' : 'DROPPED'}`);
}

console.log(`${imported.todos.length} to-dos, ${imported.notes.length} notes, ${imported.people.length} people, ${imported.images.length} images imported; round trip ${ok ? 'OK' : 'FAILED'}`);
for (const [from, to] of imported.images) console.log(`  image ${from} → ${to}`);
const again2 = mergeImport(data, importOld(walk(old), data.people), old);
console.log(`re-import adds ${again2.todos} to-dos, ${again2.notes} notes`);
for (const n of data.notes) console.log(n.entries ? `  ↻ ${n.title} [#${n.actionTag}] ${n.entries.length} entries` : `  • ${n.title || '(untitled)'}${n.actionTag ? ` [#${n.actionTag}]` : ''}`);
if (process.argv.includes('--show')) for (const [p, t] of files) console.log(`\n===== ${p}\n${t}`);
process.exit(ok ? 0 : 1);
