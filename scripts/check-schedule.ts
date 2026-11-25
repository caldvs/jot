// Checks reading, writing and stepping through meeting schedules:  npm run check:schedule
import { describeSchedule, formatRepeats, guessSchedule, meetingDates, parseRepeats, upcomingDates } from '../src/schedule';
import type { Note } from '../src/store';
import { fromFiles, toFiles } from '../src/format';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};
const p = (t: string) => parseRepeats(t)!;

eq('weekly', p('every week on mon'), { weeks: 1, day: 1 });
eq('fortnightly with time and start', p('every 2 weeks on wed at 10:00 from 2026-11-25'), { weeks: 2, day: 3, at: '10:00', from: '2026-11-25' });
eq('monthly nth', p('monthly on 1st tue at 9:30'), { weeks: 0, day: 2, nth: 1, at: '09:30' });
eq('monthly last', p('Monthly on last Friday'), { weeks: 0, day: 5, nth: -1 });
eq('nonsense', parseRepeats('whenever'), null);
for (const t of ['every week on mon', 'every 2 weeks on wed at 10:00 from 2026-11-25', 'monthly on 1st tue at 09:30', 'monthly on last fri', 'every 4 weeks on thu from 2026-12-03'])
  eq(`round-trips: ${t}`, formatRepeats(p(t)), t);

eq('describe weekly', describeSchedule(p('every week on mon at 10:00')), 'Every Monday at 10:00');
eq('describe fortnightly', describeSchedule(p('every 2 weeks on wed')), 'Every other Wednesday');
eq('describe 4 weeks', describeSchedule(p('every 4 weeks on thu')), 'Every 4 weeks on Thursday');
eq('describe monthly', describeSchedule(p('monthly on 1st tue')), 'First Tuesday of the month');
eq('describe last', describeSchedule(p('monthly on last fri at 16:00'), false), 'Last Friday of the month');

// 2026-11-24 is a Tuesday.
eq('weekly from a Tuesday', meetingDates(p('every week on mon'), '2026-11-24', 3), ['2026-11-30', '2026-12-07', '2026-12-14']);
eq('weekly includes today', meetingDates(p('every week on tue'), '2026-11-24', 2), ['2026-11-24', '2026-12-01']);
eq('fortnightly keeps its weeks', meetingDates(p('every 2 weeks on wed from 2026-11-11'), '2026-11-24', 3), ['2026-11-25', '2026-12-09', '2026-12-23']);
eq('fortnightly, off week', meetingDates(p('every 2 weeks on wed from 2026-11-18'), '2026-11-24', 2), ['2026-12-02', '2026-12-16']);
eq('starts later', meetingDates(p('every 2 weeks on wed from 2026-12-09'), '2026-11-24', 2), ['2026-12-09', '2026-12-23']);
eq('every 4 weeks', meetingDates(p('every 4 weeks on mon from 2026-10-05'), '2026-11-24', 2), ['2026-11-30', '2026-12-28']);
eq('1st tuesday', meetingDates(p('monthly on 1st tue'), '2026-11-24', 3), ['2026-12-01', '2027-01-05', '2027-02-02']);
eq('last friday', meetingDates(p('monthly on last fri'), '2026-11-24', 3), ['2026-11-27', '2026-12-25', '2027-01-29']);
eq('3rd thursday this month has passed', meetingDates(p('monthly on 3rd thu'), '2026-11-24', 1), ['2026-12-17']);

const tue = p('every week on tue at 13:00');
eq('before the meeting: today', upcomingDates(tue, 1, new Date(2026, 10, 24, 9, 0)), ['2026-11-24']);
eq('after it: next week', upcomingDates(tue, 2, new Date(2026, 10, 24, 23, 55)), ['2026-12-01', '2026-12-08']);
eq('no set time: today all day', upcomingDates(p('every week on tue'), 1, new Date(2026, 10, 24, 23, 55)), ['2026-11-24']);

const note = (...dates: string[]) => ({ id: 'n', title: 'M', body: '', createdAt: 0, updatedAt: 0, entries: dates.map((date) => ({ id: date, date, body: 'x', createdAt: 0 })) }) as Note;
eq('guess weekly', guessSchedule(note('2026-11-23', '2026-11-16', '2026-11-09')), { weeks: 1, day: 1 });
eq('guess fortnightly', guessSchedule(note('2026-11-18', '2026-11-04', '2026-10-21')), { weeks: 2, day: 3, from: '2026-11-18' });
eq('guess monthly', guessSchedule(note('2026-11-03', '2026-10-06', '2026-09-01')), { weeks: 0, day: 2, nth: 1 });
eq('no guess: mixed days', guessSchedule(note('2026-11-22', '2026-11-16')), null);
eq('no guess: one meeting', guessSchedule(note('2026-11-22')), null);
eq('no guess: uneven', guessSchedule(note('2026-11-23', '2026-11-16', '2026-11-02')), null);

const kept = { ...note('2026-11-23'), repeats: 'every 2 weeks on wed at 10:00 from 2026-11-25' };
const files = toFiles({ todos: [], notes: [kept], people: [], trash: [] });
eq('kept in _recurring.md', [...files.entries()].find(([k]) => k.endsWith('_recurring.md'))?.[1].includes('repeats: every 2 weeks on wed at 10:00 from 2026-11-25'), true);
eq('read back from the folder', fromFiles(files).notes[0].repeats, kept.repeats);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
