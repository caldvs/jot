/**
 * The Mac's side of Jot on the phone, when the Jot folder is in Dropbox. Dropbox's own app does the syncing;
 * this tidies up after it each time Jot reads the folder:
 *
 * - **Conflicted copies.** If Jot saves a file while Dropbox is still bringing in the phone's version of it,
 *   Dropbox keeps both: "todos (Callum's conflicted copy 2026-11-25).md". Jot merges the copy into the real
 *   file and removes the copy (Dropbox keeps it in its deleted files for 30 days). There's no record of what
 *   the two had in common, so it's a union: everything either side added stays, and where both changed the
 *   same to-do or note, the Mac's version wins.
 * - **The inbox.** The "Add to Jot" Shortcut saves each capture as its own file in inbox/ (so it never
 *   touches todos.md while something else is writing it). Jot files each one as a to-do (one line) or a
 *   note (several lines, or starting "note:"; the first line is its title) and removes it.
 */
import type { Folder } from '../folder';
import { fromFiles, toFiles, type Files } from '../format';
import { uid } from '../store';
import { CONFLICTED, apply, diff, isInbox, isJotFile, mergeFiles } from './files';

/** The changes that tidy `files` up, and what they did (for a message). */
export function tidy(files: Files, now = Date.now()): { changes: [string, string | null][]; merged: string[]; filed: number } {
  // Every copy of a Jot file is taken out first (it would read as a second note with the same id), then merged in one by one.
  const copies = [...files.keys()].filter((p) => CONFLICTED.test(p) && isJotFile(p.replace(CONFLICTED, ''))).sort();
  let out: Files = new Map([...files].filter(([p]) => !copies.includes(p)));
  const merged: string[] = [];
  for (const copy of copies) {
    const real = copy.replace(CONFLICTED, '');
    // (If the real file has gone since, renamed or deleted, the copy takes its place.)
    const theirs = new Map(out).set(real, files.get(copy)!);
    const base = new Map(out);
    base.delete(real);
    out = mergeFiles(base, out, theirs);
    merged.push(real);
  }
  // Copies of anything else (a template, a README) are left for you to sort out.

  const inbox = [...out.keys()].filter(isInbox).sort();
  let filed = 0;
  if (inbox.length) {
    const jot = new Map([...out].filter(([p]) => isJotFile(p)));
    const data = fromFiles(jot);
    for (const p of inbox) {
      const text = out.get(p)!.replace(/\r\n/g, '\n').trim();
      out.delete(p);
      if (!text) continue;
      const [first, ...rest] = text.split('\n');
      const note = rest.join('\n').trim();
      const at = now + filed++; // keeps them in the order they came in
      if (note || /^note:/i.test(first)) data.notes.push({ id: uid(), title: first.replace(/^note:\s*/i, '').trim(), body: note, createdAt: at, updatedAt: at });
      else data.todos.push({ id: uid(), title: first.replace(/\s+/g, ' ').trim(), done: false, createdAt: at });
    }
    for (const [p, t] of toFiles(data)) out.set(p, t);
  }
  return { changes: diff(files, out), merged, filed };
}

/** The Mac's folder, tidied as it's read (see above). */
export function tidied(inner: Folder): Folder {
  return {
    ...inner,
    async read() {
      const files: Files = new Map(await inner.read());
      if (![...files.keys()].some((p) => CONFLICTED.test(p) || isInbox(p))) return [...files];
      const { changes } = tidy(files);
      if (!changes.length) return [...files];
      await inner.write(changes);
      return [...apply(files, changes)];
    },
  };
}
