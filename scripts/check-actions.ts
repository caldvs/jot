// Checks that a meeting's checklist lines and its to-dos stay in step:  npm run check:actions
import { actionsIn, relink, setTyping, syncActions, withoutMarkers } from '../src/actions';
import { fromFiles, toFiles } from '../src/format';
import { restore, trashEntry, trashNote, type Data, type Note, type Todo } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const meeting = (body: string, id = 'm1'): Note => ({
  id,
  title: 'Product sync',
  body: '',
  createdAt: 1,
  updatedAt: 1,
  entries: [{ id: `${id}-e1`, date: '2026-11-23', body, createdAt: 1 }],
});
const data = (notes: Note[], todos: Todo[] = []): Data => ({ notes, todos, people: [], trash: [] });
const body = (d: Data, n = 0) => d.notes[n].entries![0].body;
const ids = (b: string) => [...b.matchAll(/todo:([\w-]+)/g)].map((m) => m[1]);
/** An edit to the first entry's body, then the sync. */
const edit = (d: Data, b: string) => syncActions(d, { ...d, notes: d.notes.map((n, i) => (i ? n : { ...n, entries: [{ ...n.entries![0], body: b }] })) });

// Writing a checklist line makes a to-do, tagged with the meeting.
const empty = data([meeting('## Decisions')]);
let d = edit(empty, '## Decisions\n- [ ] Priya to send the quote');
eq('a new line becomes a to-do', d.todos.map((t) => t.title), ['Priya to send the quote #product-sync']);
eq('the line gets its id', ids(body(d)), [d.todos[0].id]);
eq('the marker sits after the box', body(d).split('\n')[1].replace(/todo:[\w-]+/, 'todo:ID'), '- [ ] <!-- todo:ID --> Priya to send the quote');
eq('markers hide from previews', withoutMarkers(body(d)), '## Decisions\n- [ ] Priya to send the quote');
eq('actionsIn finds it', [...actionsIn(d.notes[0]).keys()], [d.todos[0].id]);
const id = d.todos[0].id;

// Editing and ticking the line.
let d2 = edit(d, body(d).replace('send the quote', 'send the SSO quote'));
eq('editing the line renames the to-do', d2.todos[0].title, 'Priya to send the SSO quote #product-sync');
d2 = edit(d2, body(d2).replace('[ ]', '[x]'));
eq('ticking the line ticks the to-do', [d2.todos[0].done, typeof d2.todos[0].doneAt], [true, 'number']);
d2 = edit(d2, body(d2).replace('[x]', '[ ]'));
eq('unticking unticks', [d2.todos[0].done, d2.todos[0].doneAt], [false, undefined]);

// The other way: the to-do changes in To-Dos.
const setTodo = (x: Data, t: Partial<Todo>) => syncActions(x, { ...x, todos: x.todos.map((y) => (y.id === id ? { ...y, ...t } : y)) });
let d3 = setTodo(d, { done: true, doneAt: 5 });
eq('ticking the to-do ticks the line', body(d3).includes('- [x] <!-- todo:'), true);
d3 = setTodo(d, { title: 'Priya to send the quote today #product-sync' });
eq('renaming the to-do renames the line', body(d3).endsWith('--> Priya to send the quote today'), true);
d3 = setTodo(d, { title: 'Priya to send the quote #product-sync !' });
eq('the meeting tag stays out of the line', body(d3).endsWith('--> Priya to send the quote !'), true);
const gone = syncActions(d, { ...d, todos: [] });
eq('deleting the to-do deletes its line', body(gone), '## Decisions');
eq('a due date alone leaves the line be', syncActions(d, { ...d, todos: d.todos.map((t) => ({ ...t, due: '2026-12-01' })) }).notes, d.notes);

// Lines removed, emptied, copied, moved.
eq('deleting the line deletes the to-do', edit(d, '## Decisions').todos, []);
const emptied = edit(d, body(d).replace('Priya to send the quote', ''));
eq('emptying the line drops the to-do and its id', [emptied.todos.length, ids(body(emptied)).length], [0, 0]);
const copied = edit(d, `${body(d)}\n${body(d).split('\n')[1]}`);
eq('a pasted copy becomes a second to-do', [copied.todos.length, new Set(ids(body(copied))).size], [2, 2]);
eq('an empty checklist line makes nothing', edit(empty, '- [ ] ').todos, []);
const two = data([meeting(body(d)), meeting('', 'm2')], d.todos);
const moved = syncActions(two, {
  ...two,
  notes: [
    { ...two.notes[0], entries: [{ ...two.notes[0].entries![0], body: '## Decisions' }] },
    { ...two.notes[1], entries: [{ ...two.notes[1].entries![0], body: body(d) }] },
  ],
});
eq('a line moved to another meeting keeps its to-do', moved.todos.map((t) => t.id), [id]);

// Only meetings; untouched entries are left alone.
const plain: Note = { id: 'p', title: 'Shopping', body: '- [ ] Milk', createdAt: 1, updatedAt: 1 };
eq('a one-off note is not synced', syncActions(data([plain]), data([{ ...plain, body: '- [ ] Milk and eggs' }])).todos, []);
const old = data([meeting('- [ ] Written before Jot linked actions')]);
eq('an old line waits until its entry is edited', syncActions(old, { ...old, todos: [] }).todos, []);
eq('nothing to do: the same data back', syncActions(d, d) === d, true);

// The line being typed waits until you leave it.
setTyping('- [ ] h');
const typed = edit(empty, '## Decisions\n- [ ] h');
eq('no to-do on the first letter', typed.todos, []);
setTyping(null);
const left = relink(typed, typed.notes[0].entries![0].id);
eq('leaving the line makes it', left.todos.map((t) => t.title), ['h #product-sync']);
eq('relinking again changes nothing', relink(left, left.notes[0].entries![0].id).todos.length, 1);

// Deleting a meeting takes its open actions to the Trash, and restoring brings them back.
const ticked = setTodo(d, { done: true, doneAt: 5 });
const entryId = d.notes[0].entries![0].id;
const binned = syncActions(d, trashEntry(d, 'm1', entryId));
eq('deleting a meeting trashes its open actions', binned.todos, []);
eq('they wait with it in the Trash', binned.trash[0].kind === 'entry' && binned.trash[0].todos?.map((t) => t.id), [id]);
eq('done actions stay in the Logbook', syncActions(ticked, trashEntry(ticked, 'm1', entryId)).todos.map((t) => t.id), [id]);
const back = syncActions(binned, restore(binned, entryId));
eq('restoring brings the actions back, still linked', [back.todos.map((t) => t.id), ids(body(back))], [[id], [id]]);
const wholeNote = syncActions(d, trashNote(d, 'm1'));
eq('deleting the whole note does the same', [wholeNote.todos.length, syncActions(wholeNote, restore(wholeNote, 'm1')).todos.map((t) => t.id)], [0, [id]]);

// The marker survives the files.
const round = fromFiles(toFiles(d));
eq('saved and read back', [body(round), round.todos[0].id], [body(d), id]);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
