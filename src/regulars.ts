/**
 * Who usually comes to a group meeting: anyone at 2 or more of the last 4 meetings that have people on them,
 * most often first, then whoever came most recently. With only one such meeting, everyone at it; with none
 * yet, the note's own "With" list (what a new note was set up with).
 */
type Meeting = { date: string; createdAt?: number; people?: string[] };

export const REGULAR_WINDOW = 4;
export const REGULAR_MIN = 2;

export function regularsOf(note: { people?: string[]; entries?: Meeting[] }): string[] {
  const recent = [...(note.entries ?? [])]
    .filter((e) => e.people?.length)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.createdAt ?? 0) - (a.createdAt ?? 0))
    .slice(0, REGULAR_WINDOW);
  if (!recent.length) return note.people ?? [];
  const min = recent.length === 1 ? 1 : REGULAR_MIN;
  const seen = new Map<string, { n: number; at: number }>();
  recent.forEach((m, at) => new Set(m.people).forEach((h) => {
    const s = seen.get(h);
    if (s) s.n++;
    else seen.set(h, { n: 1, at });
  }));
  return [...seen].filter(([, s]) => s.n >= min).sort(([, a], [, b]) => b.n - a.n || a.at - b.at).map(([h]) => h);
}

/** Whether the meetings have taken over from the "With" list. */
export const hasMeetingPeople = (note: { entries?: Meeting[] }) => !!note.entries?.some((e) => e.people?.length);
