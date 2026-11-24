// Checks who counts as a group meeting's regulars:  npm run check:regulars
import { regularsOf } from '../src/regulars';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};
const m = (date: string, people: string[]) => ({ date, people });

const weekly = {
  people: ['maya', 'callum', 'ed', 'lisa'],
  entries: [m('2026-11-23', ['maya', 'callum', 'ed', 'lisa', 'eddie']), m('2026-11-17', ['maya', 'callum', 'ed', 'lisa', 'eddie']), m('2026-11-10', ['jo', 'jamal']), m('2026-11-03', ['jo', 'ivy'])],
};
eq('2 of the last 4 are regulars; once is not', regularsOf(weekly), ['maya', 'callum', 'ed', 'lisa', 'eddie', 'jo']);
eq('only the last 4 meetings count', regularsOf({ entries: [...weekly.entries, m('2026-10-27', ['jamal']), m('2026-10-20', ['jamal'])] }).includes('jamal'), false);
eq('meetings without people are skipped', regularsOf({ entries: [m('2026-11-24', []), m('2026-11-23', ['a']), m('2026-11-16', ['a', 'b'])] }), ['a']);
eq('most often first, then most recent', regularsOf({ entries: [m('2026-11-23', ['b', 'a']), m('2026-11-16', ['a', 'b', 'c']), m('2026-11-09', ['a', 'c'])] }), ['a', 'b', 'c']);
eq('one meeting: everyone at it', regularsOf({ entries: [m('2026-11-23', ['a', 'b'])] }), ['a', 'b']);
eq('no meetings yet: the note\'s "With" list', regularsOf({ people: ['x', 'y'], entries: [m('2026-11-23', [])] }), ['x', 'y']);
eq('order of entries does not matter', regularsOf({ entries: [...weekly.entries].reverse() }), regularsOf(weekly));

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
