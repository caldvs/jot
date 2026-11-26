/** Small facts about notes shared by the notes views: what kind a note is, how dates show, a new meeting entry. */
import { todayKey, uid, type Entry, type Note } from './store';
import { IMAGE_MD } from './NoteImage';
import { templateText } from './templates';

export const isRecurring = (n: Note) => Array.isArray(n.entries);
/** A recurring note with one other person: one person attached, or titled "1:1 with …". */
export const isOneToOne = (n: Note) => n.people?.length === 1 || /^1[:-]1\b/i.test(n.title.trim());
/** "20 Nov" (or "Fri 20 Nov"), with the year only when it isn't this year. */
export const shortDate = (key: string, weekday = false) => {
  const d = new Date(`${key}T12:00`);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
};
/** An entry nothing was written in: empty, or just its note's template as it started. */
export const untouched = (e: Entry, n: Note) => !e.body.trim() || (!!n.template && e.body.trim() === templateText(n.template).trim());
/** A note nobody wrote anything in. */
export const isBlank = (n: Note) => !n.title.trim() && !n.body.trim() && !(n.entries ?? []).some((e) => e.body.trim());

/** Where a clipped note came from: a "Source: …" line near the top, or a first line that's just a link. */
export function sourceOf(body: string) {
  const lines = body.replace(IMAGE_MD, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 3);
  const line = lines.find((l) => /^\**(source|from|via)\**\s*:/i.test(l)) ?? (/^(<?https?:\/\/\S+>?|\[[^\]]*\]\(https?:\/\/[^)]+\))$/.test(lines[0] ?? '') ? lines[0] : undefined);
  const url = line?.match(/https?:\/\/[^\s)>\]]+/)?.[0];
  if (!url) return undefined;
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return undefined;
  }
}

export const newEntry = (tag?: string): Entry => ({ id: uid(), date: todayKey(), body: tag ? `\n\n#${tag}` : '', createdAt: Date.now() });
