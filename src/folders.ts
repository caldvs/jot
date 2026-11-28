/**
 * Notes as folders: a Collection can sit inside another (its `parent`), as deep as you like. On disk that's just
 * folders inside folders under pages/ (see format.ts). These are the small questions the tree needs answered.
 * A top-level folder has its own colour; the ones inside it share it.
 */
import type { Collection, Data } from './store';

const all = (d: Data) => d.collections ?? [];

/** Notes' own top level: a note here sits in Notes in no folder, saved straight in pages/ (format.ts). */
export const TOP = '_top';

/** Is this a place in Notes: Notes' top level, or a folder that's still there? (Otherwise a note is a meeting.) */
export const inNotes = (cols: Collection[], id: string | undefined) => !!id && (id === TOP || cols.some((c) => c.id === id));

/** The folders directly inside `parent` (or the top-level ones), in the order they were made. */
export function childrenOf(cols: Collection[], parent: string | undefined) {
  // A folder whose parent has gone counts as top-level, so it never disappears.
  const top = (c: Collection) => !c.parent || !cols.some((p) => p.id === c.parent);
  return cols.filter((c) => (parent === undefined ? top(c) : c.parent === parent));
}

/** From the top folder down to this one. Stops at a loop or a missing parent rather than going round for ever. */
export function pathOf(cols: Collection[], id: string | undefined): Collection[] {
  const out: Collection[] = [];
  const seen = new Set<string>();
  let c = cols.find((x) => x.id === id);
  while (c && !seen.has(c.id)) {
    seen.add(c.id);
    out.unshift(c);
    c = c.parent ? cols.find((x) => x.id === c!.parent) : undefined;
  }
  return out;
}

/** This folder and every folder inside it, at any depth. */
export function within(cols: Collection[], id: string): Set<string> {
  const out = new Set<string>([id]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const c of cols) if (c.parent && out.has(c.parent) && !out.has(c.id)) (out.add(c.id), (grew = true));
  }
  return out;
}

/** A folder's colour: its top folder's. */
export const colorOf = (cols: Collection[], id: string | undefined) => pathOf(cols, id)[0]?.color ?? '#8e8e93';

/** "Home › House › Renovation". */
export const pathLabel = (cols: Collection[], id: string | undefined) => pathOf(cols, id).map((c) => c.name).join(' › ');

/** How many notes are in a folder, counting the folders inside it. */
export function noteCount(d: Data, id: string) {
  const ids = within(all(d), id);
  return d.notes.filter((n) => !n.entries && n.collection && ids.has(n.collection)).length;
}

/** Can `id` go inside `into`? Not into itself or anything inside it. */
export const canNest = (cols: Collection[], id: string, into: string | undefined) => into === undefined || !within(cols, id).has(into);

/** Every folder, parents before children, each with its depth: for menus that list them all. */
export function flatTree(cols: Collection[]): { c: Collection; depth: number }[] {
  const out: { c: Collection; depth: number }[] = [];
  const walk = (parent: string | undefined, depth: number, seen: Set<string>) => {
    for (const c of childrenOf(cols, parent)) {
      if (seen.has(c.id)) continue;
      seen.add(c.id);
      out.push({ c, depth });
      walk(c.id, depth + 1, seen);
    }
  };
  walk(undefined, 0, new Set());
  return out;
}
