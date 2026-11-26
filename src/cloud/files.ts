/**
 * The files that sync between the Mac's Jot folder (through Dropbox) and the phone, and how two sets of changes
 * to them are put together. Used by the phone (replica.ts) and the Mac (conflicts.ts).
 */
import { fromFiles, toFiles, type Files } from '../format';
import { mergeData } from '../merge';

/** Dropbox's "todos (Callum's conflicted copy 2026-11-25).md": the Mac app merges these in (conflicts.ts). */
export const CONFLICTED = / \([^()]*conflicted copy[^()]*(?:\(\d+\))?\)(?=\.[^./]+$)/i;
/** Captures from the "Add to Jot" Shortcut, one file each, waiting for the Mac app to file them (conflicts.ts). */
export const isInbox = (path: string) => /^inbox\/[^/]+\.(md|txt)$/i.test(path);

/**
 * What the phone keeps of a space (the same rule as read_tree in lib.rs): markdown anywhere outside dot
 * folders, and .jot/*.json. Not Dropbox's conflicted copies or the inbox: the Mac app sorts those out.
 */
export function syncable(path: string) {
  const parts = path.split('/');
  if (parts.some((p) => !p || p === '.' || p === '..')) return false;
  if (CONFLICTED.test(path) || isInbox(path)) return false;
  if (parts.length === 2 && parts[0] === '.jot') return parts[1].endsWith('.json') && !parts[1].startsWith('.');
  return path.endsWith('.md') && parts.every((p) => !p.startsWith('.'));
}

/** An image under attachments/ (the same rule as image_path in lib.rs). */
export const isImage = (path: string) =>
  path.startsWith('attachments/') && !path.split('/').some((p) => !p || p === '.' || p === '..') && /\.(png|jpe?g|gif|webp|heic|svg)$/i.test(path);

/** Files that are Jot's data (the rest, like templates/ or a README, sync as plain files). Same as useData.ts. */
export const isJotFile = (p: string) =>
  p === 'todos.md' || /^(notes|people)\/[^/]+\.md$/.test(p) || /^(recurring|pages)\/[^/]+\/[^/]+\.md$/.test(p) || /^\.jot\/[^/]+\.json$/.test(p);

/** The changes that turn `from` into `to`: [path, text] for new or changed files, [path, null] for removed ones. */
export function diff(from: Files, to: Files): [string, string | null][] {
  const out: [string, string | null][] = [];
  for (const [p, text] of to) if (from.get(p) !== text) out.push([p, text]);
  for (const p of from.keys()) if (!to.has(p)) out.push([p, null]);
  return out;
}

export function apply(files: Files, changes: Iterable<[string, string | null]>): Files {
  const out = new Map(files);
  for (const [p, text] of changes) text === null ? out.delete(p) : out.set(p, text);
  return out;
}

const sameFiles = (a: Files, b: Files) => a.size === b.size && [...a].every(([p, t]) => b.get(p) === t);

/**
 * The Jot files as Jot itself would write them. Things typed into a file by hand get their id (and created
 * time) written down this way, so every copy of the folder calls them the same thing before they're merged.
 * Only files that change are returned; files Jot wouldn't write are left alone.
 */
export function normalised(files: Files): [string, string][] {
  const jot = new Map([...files].filter(([p]) => isJotFile(p)));
  const out: [string, string][] = [];
  for (const [p, text] of toFiles(fromFiles(jot))) if (jot.has(p) && jot.get(p) !== text) out.push([p, text]);
  return out;
}

/**
 * Two sets of changes made from the same `base` files: Jot's data merged thing by thing (merge.ts), other
 * files (templates, a README) file by file, `mine` winning when both changed the same one.
 */
export function mergeFiles(base: Files, mine: Files, theirs: Files): Files {
  if (sameFiles(base, mine)) return theirs;
  if (sameFiles(base, theirs)) return mine;
  const jot = (f: Files) => new Map([...f].filter(([p]) => isJotFile(p)));
  const [b, m, t] = [jot(base), jot(mine), jot(theirs)];
  const out: Files = sameFiles(b, m) ? t : sameFiles(b, t) ? m : toFiles(mergeData(fromFiles(b), fromFiles(m), fromFiles(t)));
  for (const p of new Set([...base.keys(), ...mine.keys(), ...theirs.keys()])) {
    if (isJotFile(p)) continue;
    const v = base.get(p) === mine.get(p) ? theirs.get(p) : mine.get(p);
    if (v !== undefined) out.set(p, v);
  }
  return out;
}
