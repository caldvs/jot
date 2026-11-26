/**
 * Where the phone's notes come from: one space's folder in the cloud (Dropbox, see dropbox.ts), file by
 * file. Each file has a revision; a write names the revision it replaces and is refused if the file has
 * changed since, so the phone never overwrites what the Mac wrote meanwhile.
 */

/** A file's revision, or null for "it doesn't exist (yet)". */
export type Rev = string | null;

/** What changed since `cursor`: files with their new revision, or `rev: null` if removed. */
export type Listing = { cursor: string; changes: { path: string; rev: Rev }[]; full: boolean };

export interface Remote {
  /** Everything (no cursor, or `full` when the old cursor is no longer good), or what changed since. */
  list(cursor: string | null): Promise<Listing>;
  download(path: string): Promise<{ text: string; rev: string }>;
  /** Writes `text` over revision `rev` (null: only if there's no such file). `ok: false` when that's no longer so. */
  upload(path: string, text: string, rev: Rev): Promise<{ ok: true; rev: string } | { ok: false }>;
  /** Removes the file if it's still at `rev`. */
  remove(path: string, rev: string): Promise<{ ok: boolean }>;
  /** Something an <img> can show. */
  imageUrl(path: string): Promise<string>;
  putImage(path: string, bytes: Blob): Promise<void>;
}

/** The cloud wants you to sign in again. */
export class SignedOut extends Error {
  constructor() {
    super('Signed out');
  }
}
