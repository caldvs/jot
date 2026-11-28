/**
 * The scratch pad (⌃⌥N, Scratch.tsx) saves into a meeting. The pad has no data of its own, so it asks the main
 * window for somewhere to save to (`scratchTargets`), and the main window does the saving (`saveScratch`).
 */
import { recurringBadge, shows, todayKey, uid, type Data, type Note, type Scratch } from './store';
import { newBoard } from './boards';

// As in noteHelpers.ts (which brings in the editor and the folder, so isn't used here).
const isRecurring = (n: Note) => Array.isArray(n.entries);
const isOneToOne = (n: Note) => n.people?.length === 1 || /^1[:-]1\b/i.test(n.title.trim());

export type ScratchGroup = 'new' | 'today' | 'one' | 'recurring';
export type ScratchTarget = {
  /** A note's id, "new" for a new meeting, or "loose" for Scratches only (no meeting). */
  id: string;
  group: ScratchGroup;
  title: string;
  /** The avatar: initials and colour. */
  badge?: { text: string; color: string };
  /** A line under the title: when it last met, say. */
  hint?: string;
};
/** `scene`: the pad's whiteboard side (Excalidraw JSON), if it was used. */
export type ScratchSave = { id: string; text: string; title?: string; scene?: string };

const latest = (n: Note) => n.entries?.[0]?.date ?? '';
const isMeeting = (n: Note) => !n.collection;

/** Where the pad can save to: a new meeting, today's one-off meetings, then 1:1s and recurring meetings by last met. */
export function scratchTargets(data: Data): ScratchTarget[] {
  const meetings = shows(data.space, 'meetings');
  const today = todayKey();
  const out: ScratchTarget[] = [
    { id: 'new', group: 'new', title: meetings ? 'New meeting' : 'New note' },
    { id: 'loose', group: 'new', title: 'Scratches only', hint: 'No meeting' },
  ];
  if (!meetings) return out;
  const notes = data.notes.filter(isMeeting);
  const dayOf = (t: number) => new Date(t).toDateString() === new Date().toDateString();
  for (const n of notes.filter((n) => !isRecurring(n) && (dayOf(n.createdAt) || dayOf(n.updatedAt))).sort((a, b) => b.updatedAt - a.updatedAt))
    out.push({ id: n.id, group: 'today', title: n.title.trim() || 'Untitled meeting', hint: 'Today' });
  const recurring = notes.filter(isRecurring).sort((a, b) => latest(b).localeCompare(latest(a)));
  for (const n of recurring) {
    const b = recurringBadge(n, data.people);
    const last = latest(n);
    out.push({
      id: n.id,
      group: isOneToOne(n) ? 'one' : 'recurring',
      title: (isOneToOne(n) && b.person ? b.person.name : n.title.trim()) || 'Untitled',
      badge: { text: b.text, color: b.color },
      hint: last === today ? 'Today’s notes started' : last ? `Last ${last}` : undefined,
    });
  }
  return out;
}

/** Is anything drawn in this Excalidraw scene (the pad's whiteboard side)? */
export function hasDrawing(scene: string | undefined) {
  if (!scene) return false;
  try {
    const els = JSON.parse(scene).elements;
    return Array.isArray(els) && els.some((e: { isDeleted?: boolean }) => !e.isDeleted);
  } catch {
    return false;
  }
}

/**
 * Saves the pad into a meeting, leaving its notes alone: the text as a scratch, and the whiteboard side (if anything's
 * drawn) as a whiteboard, both on the same day. To a new meeting (named, or by the text's first line), a one-off
 * meeting, or a recurring meeting's entry for today (started, empty, if there isn't one). Returns the new data, what
 * to say, and the note as it was (undefined for a new one) for Undo.
 */
export function saveScratch(data: Data, { id, text, title, scene }: ScratchSave): { data: Data; said: string; before?: Note; noteId: string; scratchId?: string; boardId?: string } | null {
  const now = Date.now();
  const body = text.trim();
  const drawn = hasDrawing(scene);
  if (!body && !drawn) return null;
  const attach = (d: Data, owner?: string) => {
    let out = d;
    let scratchId: string | undefined;
    let boardId: string | undefined;
    if (body) {
      const scratch: Scratch = { id: uid(), ...(owner ? { for: owner } : {}), createdAt: now, text: body };
      out = { ...out, scratches: [...(out.scratches ?? []), scratch] };
      scratchId = scratch.id;
    }
    if (drawn) {
      const made = newBoard(out, owner);
      out = { ...made.data, boards: made.data.boards!.map((b) => (b.id === made.id ? { ...b, scene: scene!.trim() } : b)) };
      boardId = made.id;
    }
    return { data: out, scratchId, boardId };
  };
  if (id === 'loose') {
    const done = attach(data);
    return { ...done, said: 'Saved to Scratches', noteId: '' };
  }
  if (id === 'new') {
    let name = title?.trim() ?? '';
    if (!name) {
      const [first, ...more] = body.split('\n');
      if (more.join('').trim() && first.trim().length <= 80) name = first.trim();
    }
    const home = shows(data.space, 'meetings') ? undefined : data.collections?.[0]?.id;
    const note: Note = { id: uid(), title: name, body: '', createdAt: now, updatedAt: now, ...(home ? { collection: home } : {}) };
    const done = attach({ ...data, notes: [...data.notes, note] }, note.id);
    return { ...done, said: `Saved to ${name ? `“${name}”` : 'a new meeting'}`, noteId: note.id };
  }
  const at = todaysPlace(data, id, now);
  if (!at) return null;
  const done = attach(at.data, at.owner);
  return { ...done, said: `Saved to “${at.before.title.trim() || 'the meeting'}”`, before: at.before, noteId: id };
}

/**
 * Where something from the pad goes in a meeting: a one-off note itself, or a recurring meeting's entry for today
 * (started, empty, if there isn't one). `owner` is that note's or entry's id; `before` the note as it was, for Undo.
 */
function todaysPlace(data: Data, id: string, now: number): { data: Data; owner: string; before: Note } | null {
  const before = data.notes.find((n) => n.id === id);
  if (!before) return null;
  if (!isRecurring(before)) return { data, owner: before.id, before };
  const entries = before.entries ?? [];
  const existing = entries.find((e) => e.date === todayKey());
  if (existing) return { data, owner: existing.id, before };
  // Who's there starts as last time's people, as a new entry does in the app (a 1:1 keeps none).
  const last = entries.find((x) => x.people?.length)?.people ?? before.people;
  const entry = { id: uid(), date: todayKey(), body: '', createdAt: now, ...(!isOneToOne(before) && last?.length ? { people: [...last] } : {}) };
  const notes = data.notes.map((n) => (n.id === id ? { ...n, updatedAt: now, entries: [entry, ...entries] } : n));
  return { data: { ...data, notes }, owner: entry.id, before };
}

