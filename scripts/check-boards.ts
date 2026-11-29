// Checks whiteboards: how they're saved, loaded, attached and merged:  npm run check -- boards
import { boardName, boardOwner, EMPTY_SCENE, newBoard } from '../src/boards';
import { type Data, type Note } from '../src/store';
import { fromFiles, toFiles } from '../src/format';
import { mergeData } from '../src/merge';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

const old = new Date('2026-01-05').getTime();
const notes: Note[] = [
  { id: 'sync', title: 'Squad huddle', body: '', createdAt: old, updatedAt: old, entries: [{ id: 'e1', date: '2026-11-27', body: 'agenda', createdAt: old }] },
  { id: 'idea', title: 'Kickoff', body: 'Started', createdAt: old, updatedAt: old },
];
const data: Data = { todos: [], notes, people: [], trash: [] };

const loose = newBoard(data);
eq('a new board on its own: unnamed, empty, not attached', [loose.data.boards![0].title, loose.data.boards![0].scene === EMPTY_SCENE, loose.data.boards![0].for], ['', true, undefined]);
eq('…and called "Whiteboard"', boardName(loose.data, loose.data.boards![0]), 'Whiteboard');
const onDay = newBoard(data, 'e1');
const b = onDay.data.boards![0];
eq('started from a meeting day: unnamed, attached to the entry', [b.title, b.for], ['', 'e1']);
eq('…and knows its meeting and day', [boardOwner(onDay.data, b)?.note.id, boardOwner(onDay.data, b)?.date], ['sync', '2026-11-27']);
eq('a one-off note owns its board', boardOwner(newBoard(data, 'idea').data, newBoard(data, 'idea').data.boards![0])?.note.id, 'idea');

// What a board is called.
const named = (title: string, text?: string) =>
  boardName(onDay.data, { ...b, title, scene: text ? JSON.stringify({ elements: [{ type: 'text', x: 0, y: 9, text: 'lower' }, { type: 'text', x: 0, y: 1, text: `${text}\nmore` }] }) : EMPTY_SCENE });
eq('called by its first (top-most) text when it has no name', named('', 'Login flow'), 'Login flow');
eq('a name of its own wins', named('Checkout', 'Login flow'), 'Checkout');
eq('named after its meeting (from before): shown by its text instead', [named('Squad huddle 27 Nov', 'Login flow'), named('Squad huddle 27 Nov 2'), named('Squad huddle')], ['Login flow', 'Whiteboard', 'Whiteboard']);
eq('a name that only starts like the meeting is kept', named('Squad huddle retro'), 'Squad huddle retro');

// A drawing, saved and read back.
const scene = JSON.stringify({ type: 'excalidraw', version: 2, source: 'jot', elements: [{ id: 'r1', type: 'rectangle', x: 1, y: 2, text: 'has ``` and\nlines' }], appState: { viewBackgroundColor: '#ffffff' }, files: {} }, null, 2);
const drawn: Data = { ...onDay.data, boards: [{ ...b, scene }] };
const files = toFiles(drawn);
const path = [...files.keys()].find((k) => k.startsWith('whiteboards/'))!;
eq('saved as whiteboards/<title>.excalidraw.md ("Whiteboard" without a name)', path, 'whiteboards/Whiteboard.excalidraw.md');
eq('the file: front matter, # title, then the JSON in a json block', /^---\nid: .+\nfor: e1\ncreated: .+\nupdated: .+\n---\n# Whiteboard\n\n```json\n\{/.test(files.get(path)!), true);
const back = fromFiles(files);
const sec = (x: Data['boards']) => x!.map((y) => ({ ...y, createdAt: Math.floor(y.createdAt / 1000), updatedAt: Math.floor(y.updatedAt / 1000) }));
eq('round trip: the board comes back as it was (to the second)', sec(back.boards), sec(drawn.boards));
eq('round trip: the drawing is still Excalidraw JSON', JSON.parse(back.boards![0].scene).elements[0].id, 'r1');
eq('round trip: a second write is identical', [...toFiles(back)].every(([k, v]) => files.get(k) === v), true);
eq('a board file is not read as a note', back.notes.length, 2);

const theirs = { ...data, boards: [{ ...b, id: 'x', title: 'From elsewhere' }] };
eq('merge keeps boards from both sides', mergeData(data, drawn, theirs).boards!.map((x) => x.title).sort(), ['', 'From elsewhere']);
eq('no boards: no whiteboards/ files', [...toFiles(data).keys()].some((k) => k.startsWith('whiteboards/')), false);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
