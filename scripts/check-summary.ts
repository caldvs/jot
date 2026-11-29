// Checks a note written up to paste elsewhere: its outcome comes after the notes and scratch pads, before the actions:  npm run check -- summary
import './no-window';
import { noteSummary } from '../src/summary';
import { joinOutcome } from '../src/outcome';
import type { Data, Note } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n     got  ${JSON.stringify(got)}\n     want ${JSON.stringify(want)}`}`);
};

const at = new Date('2026-11-20T10:05').getTime();
const note = (body: string): Note => ({ id: 'n1', title: 'Launch review', body, createdAt: at, updatedAt: at, actionTag: 'launch' });
const data = (n: Note): Data => ({
  todos: [{ id: 't1', title: 'Send the notes #launch', done: false, createdAt: at } as Data['todos'][number]],
  notes: [n],
  people: [],
  trash: [],
  scratches: [{ id: 's1', for: 'n1', text: 'Quota from 100 to 500', createdAt: at, updatedAt: at }],
});

const n = note(joinOutcome('Went through the launch.\n- On track', 'Ship on **Monday**'));
eq(
  'markdown: notes, scratch pad, outcome, then actions',
  noteSummary(data(n), n, 'markdown').split('\n'),
  ['## Launch review', '', 'Went through the launch.', '- On track', '', '### Scratch pad · 10:05', 'Quota from 100 to 500', '', '### Outcome', 'Ship on **Monday**', '', '### Actions', '- [ ] Send the notes'],
);
const plain = noteSummary(data(n), n, 'plain').split('\n');
eq('plain: the outcome under a plain heading, its markdown taken out, before the actions', plain.slice(plain.indexOf('Outcome') - 1, plain.indexOf('Outcome') + 4), ['', 'Outcome', 'Ship on Monday', '', 'Actions']);
const none = note('Went through the launch.');
eq('no outcome: no Outcome heading', noteSummary(data(none), none, 'markdown').includes('Outcome'), false);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
