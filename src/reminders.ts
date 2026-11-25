/**
 * Reminders. A to-do's date can have a time ("Fri 17:00"); a to-do with a time notifies before it,
 * 1 hour before unless changed. `remind:` in its line says when:
 *
 *   at      at the time                    10m   10 minutes before
 *   1h      1 hour before (the default)    1d    1 day before
 *   nudge   louder as it gets close: the morning of, 1 hour before, then 10 minutes before with a sound
 *   off     no notification
 *
 * A high or urgent to-do still open an hour after its time asks once more. To-dos due at the same moment
 * share one notification; when they're for the same meeting ("Next 1:1 with Sam" in When sets a to-do's
 * time to that meeting's), it's named after the meeting: "1:1 with Sam in 1 hour · 2 things to bring up".
 */
import { scheduleOf, guessSchedule, upcomingDates, type Schedule } from './schedule';
import { dayKey, mentionsIn, noteTag, parseDay, plainTitle, priorityOf, recurringBadge, todoTags, type Data, type Note, type Person, type Todo } from './store';

export type Remind = 'at' | '10m' | '1h' | '1d' | 'nudge' | 'off';
export const DEFAULT_REMIND: Remind = '1h';
export const REMIND_CHOICES: { value: Remind; label: string }[] = [
  { value: 'at', label: 'At the time' },
  { value: '10m', label: '10 min before' },
  { value: '1h', label: '1 hour before' },
  { value: '1d', label: '1 day before' },
  { value: 'nudge', label: 'Nudge me as it gets close' },
];

const MIN = 60_000;
const MORNING: [number, number] = [9, 0];
const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** When a to-do is due, if it has a time. */
export function dueAt(t: Pick<Todo, 'due' | 'dueTime'>): Date | null {
  if (!t.due || !t.dueTime) return null;
  const d = parseDay(t.due);
  const [h, m] = t.dueTime.split(':').map(Number);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
}

/** How a to-do notifies: null when it has no time or its reminder is off. */
export function remindOf(t: Pick<Todo, 'due' | 'dueTime' | 'remind' | 'done'>): Remind | null {
  if (t.done || !dueAt(t)) return null;
  const r = (t.remind ?? DEFAULT_REMIND) as Remind;
  return r === 'off' ? null : r;
}

// ---- Meetings ----

export type Meeting = {
  /** The meeting's #tag. */
  tag: string;
  title: string;
  note: Note;
  schedule: Schedule | null;
  /** The schedule was read from past meetings rather than set. */
  guessed: boolean;
  /** When it next meets; null with no schedule. Without a time in the schedule, 00:00 that day. */
  next: Date | null;
  /** False when the schedule gives a day but no time. */
  timed: boolean;
};

/** Every recurring note, with when it next meets. */
export function meetingsOf(notes: Note[], now: Date): Meeting[] {
  return notes
    .filter((n) => n.entries && noteTag(n))
    .map((note) => {
      const set = scheduleOf(note);
      const schedule = set ?? guessSchedule(note);
      const day = schedule ? upcomingDates(schedule, 1, now)[0] : undefined;
      let next: Date | null = null;
      if (day) {
        const d = parseDay(day);
        const [h, m] = schedule!.at ? schedule!.at.split(':').map(Number) : [0, 0];
        next = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, m);
      }
      return { tag: noteTag(note), title: note.title, note, schedule, guessed: !set && !!schedule, next, timed: !!schedule?.at };
    });
}

/** The meetings a to-do belongs to, its own first: one with its #tag, then a 1:1 with someone it @mentions. */
export function meetingsFor(todo: Todo, meetings: Meeting[], people: Person[]): Meeting[] {
  const tags = todoTags(todo);
  const mentions = mentionsIn(todo.title);
  const score = (m: Meeting) => {
    if (tags.includes(m.tag)) return 2;
    const handle = recurringBadge(m.note, people).person?.handle.toLowerCase();
    return handle && mentions.includes(handle) ? 1 : 0;
  };
  return meetings
    .map((m) => [m, score(m)] as const)
    .filter(([, s]) => s > 0)
    .sort((a, b) => b[1] - a[1] || (a[0].next?.getTime() ?? Infinity) - (b[0].next?.getTime() ?? Infinity))
    .map(([m]) => m);
}

/** What setting a to-do's When to a meeting's next time changes. */
export const whenFromMeeting = (m: Meeting): Pick<Todo, 'due' | 'dueTime'> => ({ due: dayKey(m.next!), dueTime: m.timed ? clock(m.next!) : undefined });

// ---- How close it is ----

export type Urgency = 'later' | 'tomorrow' | 'today' | 'soon' | 'now' | 'overdue';
const dayIndex = (d: Date) => Math.round(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 864e5);

export function urgencyOf(at: Date, now: Date): Urgency {
  const ms = at.getTime() - now.getTime();
  if (ms < 0) return 'overdue';
  if (ms <= 10 * MIN) return 'now';
  if (ms <= 60 * MIN) return 'soon';
  const days = dayIndex(at) - dayIndex(now);
  return days === 0 ? 'today' : days === 1 ? 'tomorrow' : 'later';
}

export type Stage = { at: Date; label: string; sound: boolean; kind: 'morning' | 'hour' | 'imminent' | 'at' | 'before' | 'again' };

/** The notifications a to-do sends, earliest first. */
export function stagesFor(todo: Todo): Stage[] {
  const t = dueAt(todo);
  const r = remindOf(todo);
  if (!t || !r) return [];
  const minus = (min: number) => new Date(t.getTime() - min * MIN);
  let stages: Stage[];
  if (r === 'nudge') {
    const morning = new Date(t.getFullYear(), t.getMonth(), t.getDate(), ...MORNING);
    stages = [];
    // Only worth its own nudge when the time is well after it.
    if (t.getTime() - morning.getTime() >= 90 * MIN) stages.push({ at: morning, label: 'Morning of', sound: false, kind: 'morning' });
    stages.push({ at: minus(60), label: '1 hour before', sound: false, kind: 'hour' });
    stages.push({ at: minus(10), label: '10 min before', sound: true, kind: 'imminent' });
  } else if (r === 'at') stages = [{ at: t, label: 'At the time', sound: true, kind: 'at' }];
  else {
    const min = ({ '10m': 10, '1h': 60, '1d': 24 * 60 } as Record<string, number>)[r];
    stages = [{ at: minus(min), label: REMIND_CHOICES.find((c) => c.value === r)!.label, sound: true, kind: 'before' }];
  }
  if (priorityOf(todo) > 0) stages.push({ at: new Date(t.getTime() + 60 * MIN), label: 'Again an hour later, if still open', sound: false, kind: 'again' });
  return stages;
}

const SHORT_DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "in 25 min", "15:00", "Tomorrow 09:00", "Fri 09:00", "Mon 7 Dec 09:00". */
export function whenLabel(at: Date, now: Date, withTime = true): string {
  const ms = at.getTime() - now.getTime();
  if (withTime && ms >= 0 && ms < 60 * MIN) return `in ${Math.max(1, Math.round(ms / MIN))} min`;
  const days = dayIndex(at) - dayIndex(now);
  const day =
    days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : days > 1 && days < 7 ? SHORT_DAYS[at.getDay()] : `${SHORT_DAYS[at.getDay()]} ${at.getDate()} ${SHORT_MONTHS[at.getMonth()]}`;
  if (!withTime) return day;
  return days === 0 ? clock(at) : `${day} ${clock(at)}`;
}

/** "in 1 hour", "in 10 minutes", "tomorrow at 17:00": how far off the time is, as a notification says it. */
function untilText(stage: Stage, at: Date): string {
  const min = Math.round((at.getTime() - stage.at.getTime()) / MIN);
  if (min <= 0) return 'now';
  if (min < 60) return `in ${min} minutes`;
  if (min === 60) return 'in 1 hour';
  if (min < 24 * 60) return `today at ${clock(at)}`;
  return dayIndex(at) - dayIndex(stage.at) === 1 ? `tomorrow at ${clock(at)}` : `${SHORT_DAYS[at.getDay()]} at ${clock(at)}`;
}

// ---- Notifications ----

/** One notification, for the scheduler in the Mac app (src-tauri/src/alerts.rs). `at` is ms since 1970. */
export type Alert = { key: string; at: number; title: string; body: string; sound: boolean };

const list = (titles: string[]) => (titles.length <= 2 ? titles.join(' and ') : `${titles.slice(0, 2).join(', ')} and ${titles.length - 2} more`);
const label = (t: Todo) => plainTitle(t.title) || t.title;
const stampOf = (d: Date) => `${dayKey(d)}T${clock(d)}`;

/** Every notification due from a moment ago to `horizonMs` ahead. To-dos due at the same moment share one. */
export function alertsFor(todos: Todo[], meetings: Meeting[], now: Date, horizonMs = 36 * 60 * MIN, graceMs = 2 * MIN): Alert[] {
  const lo = now.getTime() - graceMs;
  const hi = now.getTime() + horizonMs;
  const groups = new Map<string, { stage: Stage; due: Date; todos: Todo[] }>();
  for (const todo of todos) {
    const due = dueAt(todo);
    if (!due) continue;
    for (const stage of stagesFor(todo)) {
      if (stage.at.getTime() < lo || stage.at.getTime() > hi) continue;
      // "Still open" is about one to-do; the rest group by the moment they're due and when they notify.
      const key = stage.kind === 'again' ? `again:${todo.id}` : `${stampOf(due)}:${stampOf(stage.at)}:${stage.kind === 'morning' ? 'm' : ''}`;
      const g = groups.get(key) ?? { stage, due, todos: [] };
      g.todos.push(todo);
      groups.set(key, g);
    }
  }
  const out: Alert[] = [];
  for (const { stage, due, todos: items } of groups.values()) {
    const ids = items.map((t) => t.id).sort().join(',');
    const key = `${ids}:${stampOf(due)}:${stampOf(stage.at)}`;
    if (stage.kind === 'again') {
      out.push({ key, at: stage.at.getTime(), title: `Still open: ${label(items[0])}`, body: `It was due at ${clock(due)}`, sound: false });
      continue;
    }
    const when = untilText(stage, due);
    // All for one meeting that's on at this time?
    const meeting = meetings.find((m) => m.timed && m.next?.getTime() === due.getTime() && items.every((t) => todoTags(t).includes(m.tag)));
    if (meeting) {
      const title = when === 'now' ? `${meeting.title} is starting` : `${meeting.title} ${when}`;
      out.push({ key, at: stage.at.getTime(), title, body: `${items.length === 1 ? 'To bring up' : `${items.length} things to bring up`}: ${list(items.map(label))}`, sound: stage.sound });
    } else if (items.length === 1) {
      const prio = priorityOf(items[0]);
      out.push({ key, at: stage.at.getTime(), title: label(items[0]), body: `${when === 'now' ? 'Due now' : `Due ${when}`}${prio === 2 ? ' · Urgent' : prio === 1 ? ' · High priority' : ''}`, sound: stage.sound });
    } else {
      out.push({ key, at: stage.at.getTime(), title: `${items.length} to-dos due ${when}`, body: list(items.map(label)), sound: stage.sound });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Open to-dos whose time has passed: the Dock badge. */
export const overdueCount = (d: Data, now: Date) => d.todos.filter((t) => !t.done && (dueAt(t)?.getTime() ?? Infinity) < now.getTime()).length;

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
/**
 * A typed day and time: "3pm", "15:30", "fri 5pm", "tomorrow 09:30", "27/11 14:00", "in 2h", "in 30m".
 * A time already past today, or a weekday already past this week, means the next one. Null if unreadable.
 */
export function readTime(text: string, now: Date): Date | null {
  const s = text.trim().toLowerCase();
  const rel = /^in\s+(\d{1,3})\s*(m|min|mins|minutes?|h|hr|hrs|hours?)$/.exec(s);
  if (rel) return new Date(now.getTime() + Number(rel[1]) * (rel[2].startsWith('h') ? 60 : 1) * MIN);
  const m = /^(?:(today|tomorrow|tmrw|sun|mon|tue|wed|thu|fri|sat)[a-z]*|(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?)?\s*(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(s);
  if (!m || (!m[6] && !m[7])) return null;
  let h = Number(m[5]);
  const min = Number(m[6] ?? 0);
  if (m[7]) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (m[7] === 'pm' ? 12 : 0);
  }
  if (h > 23 || min > 59) return null;
  if (m[2]) {
    const y = m[4] ? (m[4].length === 2 ? 2000 + Number(m[4]) : Number(m[4])) : now.getFullYear();
    const d = new Date(y, Number(m[3]) - 1, Number(m[2]), h, min);
    if (d.getMonth() !== Number(m[3]) - 1) return null;
    if (!m[4] && d < now) d.setFullYear(y + 1);
    return d;
  }
  const word = m[1];
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate(), h, min);
  if (word === 'tomorrow' || word === 'tmrw') d.setDate(d.getDate() + 1);
  else if (word && word !== 'today') {
    d.setDate(d.getDate() + ((DAYS.indexOf(word.slice(0, 3)) - now.getDay() + 7) % 7));
    if (d <= now) d.setDate(d.getDate() + 7);
  } else if (!word && d <= now) d.setDate(d.getDate() + 1);
  return d;
}
