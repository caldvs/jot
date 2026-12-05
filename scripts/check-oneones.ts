// Checks that older 1:1s ("1:1 with Maya Okafor") take their person's name:  npm run check -- oneones
import { fromFiles, toFiles } from '../src/format';
import { renameOneToOnes, type Data, type Note } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};
const t = 1_700_000_000_000;
const one = (id: string, title: string, extra: Partial<Note> = {}): Note => ({ id, title, body: '', createdAt: t, updatedAt: t, entries: [{ id: `${id}-e`, date: '2026-11-20', body: 'Talked.', createdAt: t }], ...extra });
const d: Data = {
  todos: [{ id: 'a', title: 'Send the doc #maya', done: false, createdAt: t }, { id: 'b', title: 'Book a room #1-1-with-sam', done: false, createdAt: t }],
  people: [
    { id: 'p1', name: 'Maya Okafor', handle: 'maya', createdAt: t },
    { id: 'p2', name: 'Sam Patel', handle: 'sam', createdAt: t },
    { id: 'p3', name: 'Tom Hughes', handle: 'tom', createdAt: t },
  ],
  notes: [
    one('m', '1:1 with Maya Okafor', { actionTag: 'maya', people: ['maya'] }),
    one('s', '1:1 with Sam'),
    one('x', '1:1 with Nobody'),
    one('t', '1:1 with Tom Hughes', { people: ['tom'] }),
    one('t2', 'Tom Hughes'),
    { id: 'n', title: '1:1 with Maya Okafor', body: 'a one-off', createdAt: t, updatedAt: t },
  ],
  trash: [],
};
const r = renameOneToOnes(d);
const by = (id: string) => r.notes.find((n) => n.id === id)!;
eq('named after the attached person, tag kept', [by('m').title, by('m').actionTag], ['Maya Okafor', 'maya']);
eq('no person attached: found by name, attached, old tag kept', [by('s').title, by('s').people, by('s').actionTag], ['Sam Patel', ['sam'], '1-1-with-sam']);
eq('person not found: left alone', by('x').title, '1:1 with Nobody');
eq('another meeting has the name already: left alone', by('t').title, '1:1 with Tom Hughes');
eq('a one-off meeting is left alone', by('n').title, '1:1 with Maya Okafor');
eq('to-dos unchanged', r.todos, d.todos);
eq('nothing to rename: the same data back', renameOneToOnes(r) === r, true);
const files = toFiles(r);
eq('the folder takes the new name', [...files.keys()].filter((p) => p.endsWith('_recurring.md')).sort(), [
  'recurring/1-1 with Nobody/_recurring.md',
  'recurring/1-1 with Tom Hughes/_recurring.md',
  'recurring/Maya Okafor/_recurring.md',
  'recurring/Sam Patel/_recurring.md',
  'recurring/Tom Hughes/_recurring.md',
]);
const back = fromFiles(files).notes.find((n) => n.id === 's')!;
eq('round trip keeps the name, person and tag', [back.title, back.people, back.actionTag], ['Sam Patel', ['sam'], '1-1-with-sam']);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
