// Checks where the scratch pad (⌃⌥N) saves to, and how:  npm run check -- scratch
import { hasDrawing, saveScratch, scratchTargets } from '../src/scratchSave';
import { EMPTY_SCENE } from '../src/boards';
import { todayKey, type Data, type Note } from '../src/store';
import { fromFiles, toFiles } from '../src/format';
import { mergeData } from '../src/merge';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const today = todayKey();
const now = Date.now();
const old = new Date('2026-01-05').getTime();
const notes: Note[] = [
  { id: 'one', title: '1:1 with Maya', body: '', createdAt: old, updatedAt: old, people: ['maya'], entries: [{ id: 'e1', date: '2026-11-20', body: 'last week', createdAt: old }] },
  { id: 'sync', title: 'Platform Sync', body: '', createdAt: old, updatedAt: old, entries: [{ id: 'e2', date: today, body: 'agenda', createdAt: now, people: ['maya', 'sam'] }] },
  { id: 'idea', title: 'Kickoff', body: 'Started notes', createdAt: now, updatedAt: now },
  { id: 'stale', title: 'Old one-off', body: '', createdAt: old, updatedAt: old },
  { id: 'page', title: 'Personal page', body: '', createdAt: now, updatedAt: now, collection: 'c1' },
];
const data: Data = { todos: [], notes, people: [{ id: 'p1', name: 'Maya Chen', handle: 'maya', createdAt: old }], trash: [] };

const t = scratchTargets(data);
eq('targets: new, today’s one-off, then 1:1s and meetings', t.map((x) => [x.group, x.id]), [['new', 'new'], ['new', 'loose'], ['today', 'idea'], ['recurring', 'sync'], ['one', 'one']]);
eq('a 1:1 shows the person and their initials', [t.find((x) => x.id === 'one')?.title, t.find((x) => x.id === 'one')?.badge?.text], ['Maya Chen', 'MC']);

const owned = (r: ReturnType<typeof saveScratch>) => r!.data.scratches!.find((x) => x.id === r!.scratchId)!;

const fresh = saveScratch(data, { id: 'new', text: 'Roadmap review\n- ship it\n- tell sales' })!;
const made = fresh.data.notes.find((n) => n.id === fresh.noteId)!;
eq('new meeting: named by the first line, notes empty, scratch attached whole', [made.title, made.body, owned(fresh).for === made.id, owned(fresh).text], ['Roadmap review', '', true, 'Roadmap review\n- ship it\n- tell sales']);
const named = saveScratch(data, { id: 'new', text: 'one line', title: 'Design crit' })!;
eq('new meeting: the typed name wins', named.data.notes.at(-1)!.title, 'Design crit');
eq('new meeting: one line leaves it unnamed', saveScratch(data, { id: 'new', text: 'just a thought' })!.data.notes.at(-1)!.title, '');

const into = saveScratch(data, { id: 'sync', text: 'Decided X' })!;
const sync = into.data.notes.find((n) => n.id === 'sync')!;
eq('recurring: attached to today’s entry, its notes untouched', [sync.entries!.length, sync.entries![0].body, owned(into).for], [1, 'agenda', 'e2']);

const oo = saveScratch(data, { id: 'one', text: 'Feedback' })!;
const oneOnOne = oo.data.notes.find((n) => n.id === 'one')!;
eq('1:1 with no entry today: an empty one today, scratch on it', [oneOnOne.entries!.length, oneOnOne.entries![0].date, oneOnOne.entries![0].body, owned(oo).for === oneOnOne.entries![0].id], [2, today, '', true]);

const off = saveScratch(data, { id: 'idea', text: 'More' })!;
eq('one-off: attached to the note, body untouched', [off.data.notes.find((n) => n.id === 'idea')!.body, owned(off).for], ['Started notes', 'idea']);

// Files: each scratch its own file under scratch/, and back again unchanged.
const files = toFiles(into.data);
const path = [...files.keys()].find((k) => k.startsWith('scratch/'))!;
eq('saved as scratch/<meeting> <date> <time>.md', new RegExp(`^scratch/Platform Sync ${today} \\d{2}-\\d{2}\\.md$`).test(path), true);
const back = fromFiles(files);
const toSecond = (xs: Data['scratches']) => xs!.map((x) => ({ ...x, createdAt: Math.floor(x.createdAt / 1000) }));
eq('round trip: the scratch comes back as it was (to the second, as all of Jot’s times)', toSecond(back.scratches), toSecond(into.data.scratches));
eq('round trip: a second write is identical', [...toFiles(back)].every(([k, v]) => files.get(k) === v), true);
eq('a scratch file is not read as a meeting entry', back.notes.find((n) => n.title === 'Platform Sync')!.entries!.length, 1);

// Saved here while another app changed the folder: both kept.
const theirs = { ...data, scratches: [{ id: 'x', for: 'e2', createdAt: 1, text: 'from elsewhere' }] };
eq('merge keeps scratches from both sides', mergeData(data, into.data, theirs).scratches!.map((x) => x.text).sort(), ['Decided X', 'from elsewhere']);

// Both sides of the pad: the note and the whiteboard, saved together onto the same day.
const scene = JSON.stringify({ type: 'excalidraw', version: 2, elements: [{ id: 'r', type: 'rectangle' }], appState: {}, files: {} });
eq('an empty whiteboard side counts as nothing drawn; a deleted shape too', [hasDrawing(EMPTY_SCENE), hasDrawing(JSON.stringify({ elements: [{ id: 'x', isDeleted: true }] })), hasDrawing(scene)], [false, false, true]);
const both = saveScratch(data, { id: 'sync', text: 'Decided Y', scene })!;
eq('note and whiteboard: a scratch and a board, both on today’s entry', [owned(both).for, both.data.boards![0].for, both.data.boards![0].scene], ['e2', 'e2', scene]);
const onlyBoard = saveScratch(data, { id: 'one', text: ' ', scene })!;
const oneNote = onlyBoard.data.notes.find((n) => n.id === 'one')!;
eq('only a drawing: no scratch, a board on a new day of the 1:1', [onlyBoard.scratchId, onlyBoard.data.boards![0].for === oneNote.entries![0].id, oneNote.entries!.length], [undefined, true, 2]);
const newBoth = saveScratch(data, { id: 'new', text: 'Plan\nmore', scene })!;
eq('both into a new meeting: named by the first line, board named after it', [newBoth.data.notes.at(-1)!.title, newBoth.data.boards![0].title, newBoth.data.boards![0].for === newBoth.noteId], ['Plan', 'Plan', true]);
eq('only text: no board', saveScratch(data, { id: 'idea', text: 'x', scene: EMPTY_SCENE })!.data.boards, undefined);

eq('empty text and nothing drawn: nothing saved', saveScratch(data, { id: 'new', text: '  \n ', scene: EMPTY_SCENE }), null);
eq('a meeting that’s gone: nothing saved', saveScratch(data, { id: 'nope', text: 'x' }), null);

const personal: Data = { ...data, space: { hide: ['meetings'] }, collections: [{ id: 'c1', name: 'Personal', color: '#007aff', createdAt: old }] };
eq('without Meetings: only a new note, into the first collection', [scratchTargets(personal).map((x) => x.id), saveScratch(personal, { id: 'new', text: 'a\nb' })!.data.notes.at(-1)!.collection], [['new', 'loose'], 'c1']);

const loose = saveScratch(data, { id: 'loose', text: 'just for me', scene: JSON.stringify({ elements: [{ id: 'e' }] }) })!;
eq('scratches only: no meeting made or touched, nothing attached', [loose.data.notes.length, owned(loose).for, loose.data.boards!.find((b) => b.id === loose.boardId)!.for, loose.noteId], [data.notes.length, undefined, undefined, '']);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
