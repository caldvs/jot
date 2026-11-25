/**
 * When a recurring note's meetings are: "every week on mon at 10:00", "every 2 weeks on wed from 2026-11-25",
 * "monthly on 1st tue at 9:30". Kept as that one line, `repeats:` in the note's _recurring.md, so it reads
 * the same in any editor.
 */
import { dayKey, parseDay, type Note } from './store';

export type Schedule = {
  /** 1, 2 or 4 weeks apart; 0 for once a month. */
  weeks: number;
  /** The weekday: 0 Sunday … 6 Saturday. */
  day: number;
  /** Monthly: which of the month's weekdays, 1–4, or -1 for the last. */
  nth?: number;
  /** When it starts, "10:00". */
  at?: string;
  /** Every 2 or 4 weeks: a meeting date, so the right weeks are picked. Also: no meetings before it. */
  from?: string;
};

const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NTH = ['', '1st', '2nd', '3rd', '4th'];
const NTH_WORDS = ['', 'first', 'second', 'third', 'fourth'];

export function parseRepeats(text: string | undefined): Schedule | null {
  if (!text) return null;
  const m =
    /^\s*(?:every\s+(?:(\d+)\s+weeks?|week)|(monthly))\s+on\s+(?:(1st|2nd|3rd|4th|last)\s+)?(sun|mon|tue|wed|thu|fri|sat)[a-z]*(?:\s+at\s+(\d{1,2}):(\d{2}))?(?:\s+from\s+(\d{4}-\d{2}-\d{2}))?\s*$/i.exec(text);
  if (!m) return null;
  const [, n, monthly, nth, day, h, min, from] = m;
  const weeks = monthly ? 0 : n ? Number(n) : 1;
  if (!monthly && (weeks < 1 || weeks > 8)) return null;
  const s: Schedule = { weeks, day: DAYS.indexOf(day.toLowerCase()) };
  if (monthly) s.nth = !nth || nth.toLowerCase() === 'last' ? (nth ? -1 : 1) : NTH.indexOf(nth.toLowerCase());
  if (h && Number(h) < 24 && Number(min) < 60) s.at = `${h.padStart(2, '0')}:${min}`;
  if (from) s.from = from;
  return s;
}

export function formatRepeats(s: Schedule): string {
  const when = s.weeks === 0 ? `monthly on ${s.nth === -1 ? 'last' : NTH[s.nth ?? 1]} ${DAYS[s.day]}` : `every ${s.weeks === 1 ? 'week' : `${s.weeks} weeks`} on ${DAYS[s.day]}`;
  return `${when}${s.at ? ` at ${s.at}` : ''}${s.from ? ` from ${s.from}` : ''}`;
}

/** "Every other Wednesday at 10:00", "Last Friday of the month". */
export function describeSchedule(s: Schedule, withTime = true): string {
  const day = DAY_NAMES[s.day];
  const when =
    s.weeks === 0
      ? `${s.nth === -1 ? 'Last' : capital(NTH_WORDS[s.nth ?? 1])} ${day} of the month`
      : s.weeks === 1
        ? `Every ${day}`
        : s.weeks === 2
          ? `Every other ${day}`
          : `Every ${s.weeks} weeks on ${day}`;
  return withTime && s.at ? `${when} at ${s.at}` : when;
}
const capital = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

const plus = (k: string, n: number) => {
  const d = parseDay(k);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};
const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / 864e5);

/** The month's nth (or last) weekday, as a day key. */
function nthWeekday(year: number, month: number, day: number, nth: number) {
  if (nth === -1) {
    const last = new Date(year, month + 1, 0);
    last.setDate(last.getDate() - ((last.getDay() - day + 7) % 7));
    return dayKey(last);
  }
  const first = new Date(year, month, 1);
  first.setDate(1 + ((day - first.getDay() + 7) % 7) + (nth - 1) * 7);
  return dayKey(first);
}

/** The next `count` meeting dates on or after `start`. */
export function meetingDates(s: Schedule, start: string, count: number): string[] {
  const from = s.from && s.from > start ? s.from : start;
  const out: string[] = [];
  if (s.weeks === 0) {
    const d = parseDay(from);
    for (let y = d.getFullYear(), m = d.getMonth(); out.length < count; m++) {
      const k = nthWeekday(y, m, s.day, s.nth ?? 1);
      if (k >= from) out.push(k);
    }
    return out;
  }
  let k = plus(from, (s.day - parseDay(from).getDay() + 7) % 7);
  // Every few weeks: step on to a week in step with the anchor.
  const anchor = s.from ?? '2024-01-07';
  const step = s.weeks * 7;
  if (s.weeks > 1) {
    const off = ((Math.round(daysBetween(anchor, k) / 7) % s.weeks) + s.weeks) % s.weeks;
    if (off) k = plus(k, (s.weeks - off) * 7);
  }
  while (out.length < count) {
    out.push(k);
    k = plus(k, step);
  }
  return out;
}

export const scheduleOf = (n: Note) => parseRepeats(n.repeats);

/**
 * The schedule a meeting looks to keep, from its last few written meetings: all on the same weekday and
 * a steady 1, 2 or 4 weeks apart (or the same weekday of each month). Null when there's no clear pace.
 */
export function guessSchedule(n: Note): Schedule | null {
  const dates = [...new Set((n.entries ?? []).filter((e) => e.body.trim()).map((e) => e.date))].sort().slice(-5);
  if (dates.length < 2) return null;
  const day = parseDay(dates[dates.length - 1]).getDay();
  if (dates.some((d) => parseDay(d).getDay() !== day)) return null;
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  for (const weeks of [1, 2, 4]) if (gaps.every((g) => g === weeks * 7)) return weeks === 1 ? { weeks, day } : { weeks, day, from: dates[dates.length - 1] };
  // The same weekday of each month: the 1st Tuesday, the last Friday…
  if (gaps.every((g) => g >= 28 && g <= 35)) {
    const nthOf = (k: string) => Math.ceil(parseDay(k).getDate() / 7);
    const isLast = (k: string) => parseDay(plus(k, 7)).getMonth() !== parseDay(k).getMonth();
    if (dates.every(isLast) && !dates.every((d) => nthOf(d) === nthOf(dates[0]))) return { weeks: 0, day, nth: -1 };
    if (dates.every((d) => nthOf(d) === nthOf(dates[0])) && nthOf(dates[0]) <= 4) return { weeks: 0, day, nth: nthOf(dates[0]) };
  }
  return null;
}

/** The next `count` meetings still to come: today's counts only if its time (if it has one) is still ahead. */
export function upcomingDates(s: Schedule, count: number, now = new Date()): string[] {
  const today = dayKey(now);
  const clock = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const dates = meetingDates(s, today, count + 1);
  return (dates[0] === today && s.at && s.at <= clock ? dates.slice(1) : dates).slice(0, count);
}
