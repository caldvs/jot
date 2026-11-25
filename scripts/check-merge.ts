// Checks that two apps changing the folder at once keep both sets of changes:  npm run check:merge
import { fromFiles, toFiles } from '../src/format';
import { mergeData } from '../src/merge';
import type { Data, Note, Todo } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const todo = (id: string, title: string, more: Partial<Todo> = {}): Todo => ({ id, title, done: false, createdAt: 1, ...more });
const meeting: Note = {
  id: 'm',
  title: 'Product sync',
  body: '',
  createdAt: 1,
  updatedAt: 1,
  entries: [{ id: 'e1', date: '2026-11-23', body: 'Updates', createdAt: 1 }],
};
const base: Data = { todos: [todo('a', 'Milk'), todo('b', 'Bread')], notes: [meeting], people: [], trash: [] };
const set = (d: Data, id: string, p: Partial<Todo>): Data => ({ ...d, todos: d.todos.map((t) => (t.id === id ? { ...t, ...p } : t)) });
const titles = (d: Data) => d.todos.map((t) => `${t.title}${t.done ? ' ✓' : ''}`);

// Nothing changed elsewhere: this window's data, as it is.
const mine = set(base, 'a', { title: 'Oat milk' });
eq('nothing changed elsewhere', mergeData(base, mine, base) === mine, true);

// Different to-dos, or different fields of one.
eq('each side changed a different to-do', titles(mergeData(base, set(base, 'a', { title: 'Oat milk' }), set(base, 'b', { done: true }))), ['Oat milk', 'Bread ✓']);
eq('one renamed it, the other ticked it', titles(mergeData(base, set(base, 'a', { title: 'Oat milk' }), set(base, 'a', { done: true }))), ['Oat milk ✓', 'Bread']);
eq('both renamed it: this window wins', titles(mergeData(base, set(base, 'a', { title: 'Oat milk' }), set(base, 'a', { title: 'Soy milk' }))), ['Oat milk', 'Bread']);

// Added and deleted.
const added = { ...base, todos: [...base.todos, todo('c', 'Eggs')] };
const addedThere = { ...base, todos: [...base.todos, todo('d', 'Jam')] };
eq('both added one', titles(mergeData(base, added, addedThere)).sort(), ['Bread', 'Eggs', 'Jam', 'Milk']);
const deleted = { ...base, todos: [base.todos[1]] };
eq('deleted here, untouched there', titles(mergeData(base, deleted, addedThere)), ['Bread', 'Jam']);
eq('deleted there, untouched here', titles(mergeData(base, added, deleted)), ['Bread', 'Eggs']);
eq('deleted here but changed there: kept', titles(mergeData(base, deleted, set(base, 'a', { done: true }))), ['Milk ✓', 'Bread']);

// Meeting notes: entries one by one, fields one by one.
const entry = (d: Data, i: number, body: string): Data => ({ ...d, notes: d.notes.map((n) => ({ ...n, entries: n.entries!.map((e, j) => (j === i ? { ...e, body } : e)) })) });
const withEntry = (d: Data, id: string, date: string): Data => ({ ...d, notes: d.notes.map((n) => ({ ...n, entries: [{ id, date, body: '', createdAt: 2 }, ...n.entries!] })) });
const both = mergeData(base, withEntry(base, 'e2', '2026-11-30'), { ...entry(base, 0, 'Updates, edited elsewhere'), notes: entry(base, 0, 'Updates, edited elsewhere').notes.map((n) => ({ ...n, title: 'Product sync (weekly)' })) });
eq('a new meeting here, an edit and a rename there', [both.notes[0].title, both.notes[0].entries!.map((e) => `${e.id}:${e.body}`)], ['Product sync (weekly)', ['e2:', 'e1:Updates, edited elsewhere']]);

// Through the files, as Jot does it: read, change on both sides, merge, write, read back.
const disk = toFiles(base);
const read = fromFiles(disk);
const theirs = fromFiles(toFiles(set(read, 'b', { done: true, doneAt: 5 })));
const round = fromFiles(toFiles(mergeData(read, set(read, 'a', { title: 'Oat milk' }), theirs)));
eq('through the files', titles(round), ['Oat milk', 'Bread ✓']);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
