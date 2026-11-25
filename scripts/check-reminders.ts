// Checks reminders: times on to-dos, how long before they notify, meetings, and saving:  npm run check:reminders
import { alertsFor, dueAt, meetingsFor, meetingsOf, readTime, remindOf, stagesFor, urgencyOf, whenFromMeeting, whenLabel } from '../src/reminders';
import { parseTodoLine, todoLine } from '../src/format';
import type { Note, Person, Todo } from '../src/store';

let failed = 0;
const eq = (name: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : `\n  got  ${JSON.stringify(got)}\n  want ${JSON.stringify(want)}`}`);
};

// Tuesday 24 November 2026, 14:00.
const NOW = new Date(2026, 10, 24, 14, 0);
const at = (d: number, h: number, m = 0) => new Date(2026, 10, d, h, m);
const pad = (n: number) => String(n).padStart(2, '0');
const s = (d: Date | null) => (d ? `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}` : null);

eq('3pm today', s(readTime('3pm', NOW)), '2026-11-24T15:00');
eq('9am is tomorrow', s(readTime('9am', NOW)), '2026-11-25T09:00');
eq('fri 5pm', s(readTime('fri 5pm', NOW)), '2026-11-27T17:00');
eq('tue 9am is next week', s(readTime('tue 9am', NOW)), '2026-12-01T09:00');
eq('27/11 14:00', s(readTime('27/11 14:00', NOW)), '2026-11-27T14:00');
eq('in 2h', s(readTime('in 2h', NOW)), '2026-11-24T16:00');
eq('a bare number is too vague', readTime('9', NOW), null);

// Saving.
const line = '- [ ] Send the deck #platform <!-- id:a1 created:2026-11-24T14:00:00 due:2026-11-27T17:00 remind:1d -->';
const parsed = parseTodoLine(line, 0)!;
eq('reads a due time and reminder', [parsed.due, parsed.dueTime, parsed.remind], ['2026-11-27', '17:00', '1d']);
eq('writes them back unchanged', todoLine(parsed), line);
const dayOnly = '- [ ] x <!-- id:b created:2026-11-24T14:00:00 due:2026-11-27 -->';
eq('a date alone has no time', parseTodoLine(dayOnly, 0)?.dueTime, undefined);
eq('and round-trips', todoLine(parseTodoLine(dayOnly, 0)!), dayOnly);
const early = parseTodoLine('- [ ] y <!-- id:c created:2026-11-24T14:00:00 remind:2026-11-25T10:00 -->', 0)!;
eq('a reminder saved as a time becomes the due time', [early.due, early.dueTime, early.remind], ['2026-11-25', '10:00', 'at']);
eq('an unknown reminder is dropped', parseTodoLine('- [ ] z <!-- id:d created:2026-11-24T14:00:00 remind:before:sam -->', 0)?.remind, undefined);

// Reminders follow the time.
const todo = (title: string, due?: string, dueTime?: string, remind?: string): Todo => ({ id: title, title, done: false, createdAt: 0, due, dueTime, remind });
eq('no time, no reminder', remindOf(todo('x', '2026-11-27')), null);
eq('a time notifies 1 hour before by default', remindOf(todo('x', '2026-11-27', '17:00')), '1h');
eq('unless turned off', remindOf(todo('x', '2026-11-27', '17:00', 'off')), null);
eq('done ones never', remindOf({ ...todo('x', '2026-11-27', '17:00'), done: true }), null);
const kinds = (t: Todo) => stagesFor(t).map((x) => [x.kind, s(x.at), x.sound]);
eq('1 hour before', kinds(todo('x', '2026-11-27', '17:00')), [['before', '2026-11-27T16:00', true]]);
eq('1 day before', kinds(todo('x', '2026-11-27', '17:00', '1d')), [['before', '2026-11-26T17:00', true]]);
eq('10 min before', kinds(todo('x', '2026-11-27', '17:00', '10m')), [['before', '2026-11-27T16:50', true]]);
eq('at the time', kinds(todo('x', '2026-11-27', '17:00', 'at')), [['at', '2026-11-27T17:00', true]]);
eq('nudge: louder as it gets close', kinds(todo('x', '2026-11-27', '17:00', 'nudge')), [
  ['morning', '2026-11-27T09:00', false],
  ['hour', '2026-11-27T16:00', false],
  ['imminent', '2026-11-27T16:50', true],
]);
eq('nudge for an early time skips the morning', kinds(todo('x', '2026-11-27', '09:30', 'nudge')).map((k) => k[0]), ['hour', 'imminent']);
eq('a high one asks again if still open', kinds(todo('x !', '2026-11-27', '17:00', 'at')).map((k) => k[0]), ['at', 'again']);

// Meetings.
const note = (title: string, repeats?: string, extra: Partial<Note> = {}): Note => ({ id: title, title, body: '', createdAt: 0, updatedAt: 0, entries: [], repeats, ...extra });
const meetings = meetingsOf([note('1:1 with Sam', 'every week on wed at 15:30', { people: ['sam'] }), note('Weekly team sync', 'every week on thu'), note('Lisbon ideas', undefined, { entries: undefined })], NOW);
eq('only recurring notes', meetings.map((m) => m.tag), ['1-1-with-sam', 'weekly-team-sync']);
eq('"Next 1:1 with Sam" sets the date and time', whenFromMeeting(meetings[0]), { due: '2026-11-25', dueTime: '15:30' });
eq('a meeting without a time sets the date', whenFromMeeting(meetings[1]), { due: '2026-11-26' });
const people: Person[] = [{ id: 'p', name: 'Sam Patel', handle: 'sam', createdAt: 0 }];
eq('its own meeting by #tag', meetingsFor(todo('Rota #weekly-team-sync'), meetings, people).map((m) => m.tag), ['weekly-team-sync']);
eq('a 1:1 by @mention', meetingsFor(todo('Ask @sam about it'), meetings, people).map((m) => m.tag), ['1-1-with-sam']);

// Notifications.
const alerts = alertsFor(
  [
    todo('Share promotion doc #1-1-with-sam', '2026-11-25', '15:30', 'nudge'),
    todo('Intro to analytics #1-1-with-sam', '2026-11-25', '15:30', 'nudge'),
    todo('Submit expenses !', '2026-11-24', '17:00', 'at'),
    todo('Pay rent', '2026-11-24', '18:00'),
    todo('Call the bank', '2026-11-24', '18:00'),
    todo('No time', '2026-11-24'),
  ],
  meetings,
  NOW,
);
eq('what goes out, and when', alerts.map((a) => [s(new Date(a.at)), a.title, a.body, a.sound]), [
  ['2026-11-24T17:00', 'Submit expenses', 'Due now · High priority', true],
  ['2026-11-24T17:00', '2 to-dos due in 1 hour', 'Pay rent and Call the bank', true],
  ['2026-11-24T18:00', 'Still open: Submit expenses', 'It was due at 17:00', false],
  ['2026-11-25T09:00', '1:1 with Sam today at 15:30', '2 things to bring up: Share promotion doc and Intro to analytics', false],
  ['2026-11-25T14:30', '1:1 with Sam in 1 hour', '2 things to bring up: Share promotion doc and Intro to analytics', false],
  ['2026-11-25T15:20', '1:1 with Sam in 10 minutes', '2 things to bring up: Share promotion doc and Intro to analytics', true],
]);

eq('urgency', [at(24, 13), at(24, 14, 5), at(24, 14, 45), at(24, 18), at(25, 9), at(27, 9)].map((d) => urgencyOf(d, NOW)), ['overdue', 'now', 'soon', 'today', 'tomorrow', 'later']);
eq('labels', [at(24, 14, 25), at(24, 18), at(25, 9), at(27, 9)].map((d) => whenLabel(d, NOW)), ['in 25 min', '18:00', 'Tomorrow 09:00', 'Fri 09:00']);
eq('due at', s(dueAt(todo('x', '2026-11-27', '17:00'))), '2026-11-27T17:00');

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
