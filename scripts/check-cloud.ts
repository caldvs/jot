// Checks Jot on the phone through Dropbox:  npm run check -- cloud
// - the phone's copy (src/cloud/replica.ts) against a Dropbox kept in memory, which the "Mac" edits directly
//   (as the Dropbox app would): offline edits, both sides changing things, uploads refused on a clash;
// - the Mac tidying up Dropbox's conflicted copies and the Shortcut's inbox (src/cloud/conflicts.ts).
import { createHash } from 'node:crypto';
import { fromFiles, toFiles, type Files } from '../src/format';
import { tidy } from '../src/cloud/conflicts';
import { createReplica, type Store } from '../src/cloud/replica';
import type { Remote } from '../src/cloud/remote';
import type { Data, Todo } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

/** One space's folder in Dropbox: files with revisions, a cursor per listing, uploads refused on a stale revision. */
function memoryDropbox(initial: Files) {
  const files = new Map(initial);
  const snapshots: Map<string, string>[] = [];
  let offline = false;
  let downloads = 0;
  /** Runs once, just before the next upload is checked: the Mac writing first. */
  let beforeUpload: (() => void) | null = null;
  const rev = (t: string) => createHash('sha1').update(t).digest('hex').slice(0, 12);
  const revs = () => new Map([...files].map(([p, t]) => [p, rev(t)]));
  const net = () => {
    if (offline) throw new TypeError('Load failed');
  };
  const remote: Remote = {
    async list(cursor) {
      net();
      const now = revs();
      snapshots.push(now);
      const id = String(snapshots.length - 1);
      if (cursor === null) return { cursor: id, full: true, changes: [...now].map(([path, r]) => ({ path, rev: r })) };
      const before = snapshots[Number(cursor)];
      const changes = [...now].filter(([p, r]) => before.get(p) !== r).map(([path, r]) => ({ path, rev: r as string | null }));
      for (const p of before.keys()) if (!now.has(p)) changes.push({ path: p, rev: null });
      return { cursor: id, full: false, changes };
    },
    async download(path) {
      net();
      downloads++;
      return { text: files.get(path)!, rev: rev(files.get(path)!) };
    },
    async upload(path, text, r) {
      net();
      if (beforeUpload) {
        const f = beforeUpload;
        beforeUpload = null;
        f();
      }
      const had = files.get(path);
      if (r === null ? had !== undefined && had !== text : had === undefined || rev(had) !== r) return { ok: false };
      files.set(path, text);
      return { ok: true, rev: rev(text) };
    },
    async remove(path, r) {
      net();
      const had = files.get(path);
      if (had === undefined) return { ok: true };
      if (rev(had) !== r) return { ok: false };
      files.delete(path);
      return { ok: true };
    },
    imageUrl: async (p) => p,
    putImage: async () => {},
  };
  return {
    remote,
    files,
    setOffline: (v: boolean) => (offline = v),
    nextUploadRaces: (f: () => void) => (beforeUpload = f),
    downloads: () => downloads,
  };
}

const memoryStore = (): Store => {
  const m = new Map<string, unknown>();
  return { get: async <T>(k: string) => structuredClone(m.get(k)) as T | undefined, set: async (k, v) => void m.set(k, structuredClone(v)) };
};

const todo = (id: string, title: string, more: Partial<Todo> = {}): Todo => ({ id, title, done: false, createdAt: Date.UTC(2026, 10, 25), ...more });
const data = (todos: Todo[]): Data => ({ todos, notes: [], people: [], trash: [] });
const titles = (files: Files | [string, string][]) => fromFiles(new Map(files)).todos.map((t) => `${t.title}${t.done ? ' ✓' : ''}`);
const edit = (files: Files | [string, string][], f: (d: Data) => Data): [string, string][] => {
  const before = new Map(files);
  return [...toFiles(f(fromFiles(before)))].filter(([p, t]) => before.get(p) !== t);
};
/** The Mac changing its folder, which the Dropbox app then uploads. */
const macEdits = (db: { files: Files }, f: (d: Data) => Data) => {
  for (const [p, t] of edit(db.files, f)) db.files.set(p, t);
};
const setTodo = (id: string, p: Partial<Todo>) => (d: Data) => ({ ...d, todos: d.todos.map((t) => (t.id === id ? { ...t, ...p } : t)) });
const addTodo = (t: Todo) => (d: Data) => ({ ...d, todos: [...d.todos, t] });
const quiet = () => {};
const start = toFiles(data([todo('a', 'Milk'), todo('b', 'Bread')]));

// ---- The phone's copy ----

{
  const db = memoryDropbox(start);
  let changed = 0;
  const phone = createReplica(db.remote, memoryStore(), 'k', () => changed++);
  const files = await phone.read();
  eq('the phone reads the space', titles(files), ['Milk', 'Bread']);
  const fetched = db.downloads();
  await phone.sync();
  eq('nothing changed: nothing downloaded again', db.downloads(), fetched);

  // Offline: tick Milk. It waits on the phone.
  db.setOffline(true);
  await phone.write(edit(files, setTodo('a', { done: true })));
  await phone.sync();
  eq('offline: the status says so, with one change waiting', [phone.status().state, (phone.status() as { waiting: number }).waiting], ['offline', 1]);
  eq('…and the phone still shows the change', titles(await phone.read()), ['Milk ✓', 'Bread']);

  // Meanwhile the Mac renamed Bread. Back online: the phone's upload is refused (stale revision), so it merges.
  macEdits(db, setTodo('b', { title: 'Sourdough' }));
  db.setOffline(false);
  await phone.sync();
  eq('back online: the phone change reaches Dropbox, merged with the Mac change', titles(db.files), ['Milk ✓', 'Sourdough']);
  eq('…and the phone shows the Mac change', titles(await phone.read()), ['Milk ✓', 'Sourdough']);
  eq('…and says it is synced', phone.status().state, 'synced');
  eq('…and told the app to read again', changed > 0, true);
}

{
  // Closed while offline: the change is kept on the phone and sent later.
  const db = memoryDropbox(start);
  const store = memoryStore();
  const first = createReplica(db.remote, store, 'k', quiet);
  const files = await first.read();
  db.setOffline(true);
  await first.write(edit(files, addTodo(todo('n', 'Added on the train'))));
  await first.sync();
  const reopened = createReplica(db.remote, store, 'k', quiet);
  eq('closed while offline: the change is still there when it opens again', titles(await reopened.read()).includes('Added on the train'), true);
  db.setOffline(false);
  await reopened.sync();
  eq('…and is sent once there is signal', titles(db.files).includes('Added on the train'), true);
}

{
  // The Mac writes todos.md between the phone's listing and its upload: refused, merged, sent again.
  const db = memoryDropbox(start);
  const phone = createReplica(db.remote, memoryStore(), 'k', quiet);
  const files = await phone.read();
  await phone.write(edit(files, setTodo('a', { done: true })));
  db.nextUploadRaces(() => macEdits(db, addTodo(todo('m', 'From the Mac'))));
  await phone.sync();
  eq('an upload that loses the race is merged and sent again', titles(db.files), ['Milk ✓', 'Bread', 'From the Mac']);
}

{
  // A note added on the phone is a new file; a note deleted on the Mac goes from the phone.
  const db = memoryDropbox(toFiles({ ...data([]), notes: [{ id: 'n1', title: 'Packing list', body: 'Socks', createdAt: 1, updatedAt: 1 }] }));
  const phone = createReplica(db.remote, memoryStore(), 'k', quiet);
  const files = await phone.read();
  await phone.write(edit(files, (d) => ({ ...d, notes: [...d.notes, { id: 'n2', title: 'Gift ideas', body: 'Book', createdAt: 2, updatedAt: 2 }] })));
  await phone.sync();
  eq('a note added on the phone is a new file in Dropbox', db.files.has('notes/Gift ideas.md'), true);
  db.files.delete('notes/Packing list.md');
  await phone.sync();
  eq('a note deleted on the Mac goes from the phone', fromFiles(new Map(await phone.read())).notes.map((n) => n.title), ['Gift ideas']);
}

{
  // Dropbox's conflicted copies and the inbox never reach the phone's notes (the Mac sorts them out).
  const db = memoryDropbox(new Map([...start, ['todos (Callum’s conflicted copy 2026-11-25).md', 'x'], ['inbox/2026-11-25 14-03.md', 'Buy stamps']]));
  const phone = createReplica(db.remote, memoryStore(), 'k', quiet);
  eq('conflicted copies and the inbox stay off the phone', (await phone.read()).map(([p]) => p).sort(), [...start.keys()].sort());
}

// ---- The Mac tidying up ----

{
  // Dropbox kept both: the Mac's todos.md (renamed Milk, added Eggs) and the phone's (ticked Bread, added Stamps).
  const mac = toFiles(data([todo('a', 'Oat milk'), todo('b', 'Bread'), todo('e', 'Eggs')]));
  const phone = toFiles(data([todo('a', 'Milk'), todo('b', 'Bread', { done: true }), todo('s', 'Stamps')]));
  const copy = 'todos (Callum’s conflicted copy 2026-11-25).md';
  const files = new Map([...mac, [copy, phone.get('todos.md')!]]);
  const { changes, merged } = tidy(files);
  const after = new Map(files);
  for (const [p, t] of changes) t === null ? after.delete(p) : after.set(p, t);
  eq('a conflicted copy is merged in: everything added on either side kept', titles(after).sort(), ['Bread', 'Eggs', 'Oat milk', 'Stamps']);
  eq('…the Mac wins a to-do both changed', titles(after).includes('Oat milk'), true);
  eq('…and the copy is removed', [after.has(copy), merged], [false, ['todos.md']]);
}

{
  // A note's conflicted copy doesn't show up as a second note with the same id.
  const note = { id: 'n1', title: 'Trip', body: 'Mac text', createdAt: 1, updatedAt: 1 };
  const files = toFiles({ ...data([]), notes: [note] });
  files.set('notes/Trip (Callum’s conflicted copy 2026-11-25 (1)).md', toFiles({ ...data([]), notes: [{ ...note, body: 'Phone text' }] }).get('notes/Trip.md')!);
  const { changes } = tidy(files);
  const after = new Map(files);
  for (const [p, t] of changes) t === null ? after.delete(p) : after.set(p, t);
  eq('a note’s conflicted copy: one note, the Mac’s text', fromFiles(after).notes.map((n) => [n.title, n.body]), [['Trip', 'Mac text']]);
}

{
  // The Shortcut's captures: one line is a to-do, several lines (or "note:") a note; the inbox files go.
  const files = new Map([...start, ['inbox/2026-11-25 14-03-01.md', 'Buy stamps #errands\n'], ['inbox/2026-11-25 14-04-00.md', 'Holiday ideas\nLisbon\nPorto'], ['inbox/2026-11-25 14-05-00.md', 'note: Call the plumber back']]);
  const { changes, filed } = tidy(files, Date.UTC(2026, 10, 25, 14, 10));
  const after = new Map(files);
  for (const [p, t] of changes) t === null ? after.delete(p) : after.set(p, t);
  const d = fromFiles(after);
  eq('inbox: a one-line capture becomes a to-do', d.todos.map((t) => t.title), ['Milk', 'Bread', 'Buy stamps #errands']);
  eq('…several lines or "note:" become notes', d.notes.map((n) => [n.title, n.body]), [['Holiday ideas', 'Lisbon\nPorto'], ['Call the plumber back', '']]);
  eq('…and the inbox is emptied', [filed, [...after.keys()].some((p) => p.startsWith('inbox/'))], [3, false]);
}

{
  const { changes } = tidy(new Map(start));
  eq('nothing to tidy: nothing changed', changes, []);
}

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
