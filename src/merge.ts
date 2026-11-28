/**
 * Putting together two sets of changes to the same Jot data: this window's (`mine`) and what another app wrote
 * to the folder meanwhile (`theirs`), both made from what this window last read or wrote (`base`).
 *
 * Three-way, thing by thing (to-dos, notes, meeting entries, people, collections, the Trash, matched by id), and within a
 * thing field by field. So one app ticking a to-do while another renames it keeps both. Only when both changed
 * the same field of the same thing does this window's change win; a deletion loses to an edit.
 */
import type { Board, Collection, Data, Entry, Note, Person, Scratch, Todo, Trashed } from './store';

const same = (a: unknown, b: unknown) => a === b || JSON.stringify(a) === JSON.stringify(b);

/** Field by field: each field from whichever side changed it, this window's when both did. */
function mergeFields<T extends object>(base: T, mine: T, theirs: T): T {
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  const b = base as Record<string, unknown>, m = mine as Record<string, unknown>, t = theirs as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(b), ...Object.keys(m), ...Object.keys(t)])) {
    const v = same(b[k], m[k]) ? t[k] : m[k];
    if (v !== undefined) out[k] = v;
  }
  return out as T;
}

/** Lists of things with ids, matched by id. */
function mergeList<T extends object>(base: T[], mine: T[], theirs: T[], id: (x: T) => string, one: (b: T, m: T, t: T) => T = mergeFields): T[] {
  const B = new Map(base.map((x) => [id(x), x]));
  const M = new Map(mine.map((x) => [id(x), x]));
  const T = new Map(theirs.map((x) => [id(x), x]));
  const pick = (k: string): T | undefined => {
    const b = B.get(k), m = M.get(k), t = T.get(k);
    if (!b) return m ?? t; // new here or there
    if (!m && !t) return undefined; // deleted on both sides
    if (!m) return same(b, t) ? undefined : t; // deleted here; kept if they changed it since
    if (!t) return same(b, m) ? undefined : m; // deleted there; kept if this window changed it
    return one(b, m, t);
  };
  // This window's order, with each thing only the other side has placed after the one it follows there.
  const order = [...M.keys()];
  let after = -1;
  for (const k of T.keys()) {
    const at = order.indexOf(k);
    if (at >= 0) after = at;
    else order.splice(++after, 0, k);
  }
  return order.map(pick).filter((v): v is T => v !== undefined);
}

const mergeEntries = (b: Entry[], m: Entry[], t: Entry[]) => mergeList(b, m, t, (e) => e.id);
/** A note field by field, and a recurring note's entries one by one (two apps can each add a meeting). */
function mergeNote(b: Note, m: Note, t: Note): Note {
  const out = mergeFields(b, m, t);
  if (out === m || out === t || !(b.entries || m.entries || t.entries)) return out;
  return { ...out, entries: mergeEntries(b.entries ?? [], m.entries ?? [], t.entries ?? []) };
}

export function mergeData(base: Data, mine: Data, theirs: Data): Data {
  if (same(base, mine)) return theirs;
  if (same(base, theirs)) return mine;
  const rest = (d: Data) => ({ ...d, todos: [], notes: [], people: [], trash: [], collections: [], scratches: [], boards: [] });
  return {
    ...mergeFields(rest(base), rest(mine), rest(theirs)),
    todos: mergeList<Todo>(base.todos, mine.todos, theirs.todos, (t) => t.id),
    notes: mergeList<Note>(base.notes, mine.notes, theirs.notes, (n) => n.id, mergeNote),
    people: mergeList<Person>(base.people, mine.people, theirs.people, (p) => p.id),
    trash: mergeList<Trashed>(base.trash, mine.trash, theirs.trash, (x) => `${x.kind}:${x.item.id}`),
    collections: mergeList<Collection>(base.collections ?? [], mine.collections ?? [], theirs.collections ?? [], (c) => c.id),
    scratches: mergeList<Scratch>(base.scratches ?? [], mine.scratches ?? [], theirs.scratches ?? [], (s) => s.id),
    boards: mergeList<Board>(base.boards ?? [], mine.boards ?? [], theirs.boards ?? [], (b) => b.id),
  };
}
