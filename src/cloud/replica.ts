/**
 * The phone's Jot folder: a copy of one space kept on the phone (IndexedDB), synced with Dropbox.
 *
 * It keeps each file as Dropbox last had it, with its revision (`server`), and the changes made here that
 * Dropbox hasn't taken yet (`pending`). Reading shows both. Writing adds to `pending` and syncs in the
 * background; with no signal, `pending` waits, saved on the phone, until there is one.
 *
 * Syncing: fetch what changed in Dropbox since last time (the Mac's edits, arriving through the Dropbox app),
 * merge it with what's pending here (merge.ts, thing by thing), and upload each changed file naming the
 * revision it replaces. If the Mac wrote that file in the meantime Dropbox refuses, and the round goes again
 * with the newer file. So useData.ts works with this exactly as it does with a folder on the Mac.
 * See plans/web-app.md.
 */
import type { Folder } from '../folder';
import type { Files } from '../format';
import { apply, diff, mergeFiles, syncable } from './files';
import { SignedOut, type Remote } from './remote';

export type SyncStatus =
  | { state: 'synced'; at: number }
  | { state: 'syncing'; waiting: number }
  | { state: 'offline'; waiting: number }
  | { state: 'signed-out'; waiting: number }
  | { state: 'error'; waiting: number; error: string };

/** Where the copy is kept: IndexedDB on the phone, a Map in the checks. */
export interface Store {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

type Copy = Map<string, { text: string; rev: string }>;
type Saved = { cursor: string | null; server: [string, { text: string; rev: string }][]; pending: [string, string | null][] };

/** Fires when the files changed because of a sync, so useData reads them again. */
export const FOLDER_CHANGED = 'jot:folder-changed';

export type Replica = Folder & {
  sync(): Promise<void>;
  status(): SyncStatus;
  onStatus(f: (s: SyncStatus) => void): () => void;
};

/** How long reading waits for Dropbox before showing what's on the phone. */
const READ_WAIT_MS = 4000;
const WRITE_DELAY_MS = 300;
const TRIES = 5;

const texts = (c: Copy): Files => new Map([...c].map(([p, f]) => [p, f.text]));
/** Dropbox ignores case in names: the name this copy already has for `path`, if any. */
const keyOf = (c: Copy, path: string) => {
  if (c.has(path)) return path;
  const low = path.toLowerCase();
  for (const k of c.keys()) if (k.toLowerCase() === low) return k;
  return null;
};

/** Does `f` for each item, a few at a time. */
async function each<T>(items: T[], f: (x: T) => Promise<void>, at = 6) {
  const queue = [...items];
  await Promise.all(Array.from({ length: Math.min(at, queue.length) }, async () => {
    while (queue.length) await f(queue.shift()!);
  }));
}

export function createReplica(remote: Remote, store: Store, key: string, changed: () => void = () => window.dispatchEvent(new Event(FOLDER_CHANGED))): Replica {
  let cursor: string | null = null;
  let server: Copy = new Map();
  let pending = new Map<string, string | null>();
  let loaded: Promise<void> | null = null;
  let running: Promise<void> | null = null;
  let again = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status: SyncStatus = { state: 'syncing', waiting: 0 };
  const listeners = new Set<(s: SyncStatus) => void>();
  const setStatus = (s: SyncStatus) => {
    status = s;
    for (const f of listeners) f(s);
  };

  const load = () =>
    (loaded ??= store.get<Saved>(key).then((s) => {
      if (!s) return;
      cursor = s.cursor;
      server = new Map(s.server);
      pending = new Map(s.pending);
    }));
  const save = () => store.set(key, { cursor, server: [...server], pending: [...pending] } satisfies Saved);
  const local = () => apply(texts(server), pending);

  /** What Dropbox has now: `copy` brought up to date, downloading only files whose revision moved. */
  async function pull(from: string | null, copy: Copy): Promise<{ cursor: string; copy: Copy }> {
    const listing = await remote.list(from);
    const next: Copy = listing.full ? new Map() : new Map(copy);
    const fetch: { path: string; rev: string }[] = [];
    for (const { path, rev } of listing.changes) {
      if (path.endsWith('/')) {
        // A folder went: everything in it.
        const low = path.toLowerCase();
        for (const k of [...next.keys()]) if (k.toLowerCase().startsWith(low)) next.delete(k);
        continue;
      }
      const had = keyOf(next, path) ?? keyOf(copy, path);
      if (rev === null) {
        if (had) next.delete(had);
        continue;
      }
      if (!syncable(path)) continue;
      const old = had ? copy.get(had) : undefined;
      if (old?.rev === rev) next.set(had!, old);
      else fetch.push({ path, rev });
    }
    await each(fetch, async ({ path }) => {
      const f = await remote.download(path);
      const had = keyOf(next, path);
      if (had && had !== path) next.delete(had);
      next.set(path, f);
    });
    return { cursor: listing.cursor, copy: next };
  }

  /** One round with Dropbox. */
  async function once() {
    await load();
    const sent = new Map(pending);
    const before = local();
    let got = await pull(cursor, server);
    let base = texts(server);
    let mine = apply(base, sent);
    // Once a file is in Dropbox, the change made here to it isn't pending any more (unless it changed again since).
    const taken = (p: string) => pending.get(p) === sent.get(p) && pending.delete(p);
    for (let tries = 1; ; tries++) {
      const theirs = texts(got.copy);
      const target = mergeFiles(base, mine, theirs);
      const changes = diff(theirs, target).filter(([p]) => syncable(p));
      let refused = false;
      await each(changes, async ([p, text]) => {
        const f = got.copy.get(keyOf(got.copy, p) ?? p);
        if (text !== null) {
          const r = await remote.upload(p, text, f?.rev ?? null);
          if (r.ok) got.copy.set(keyOf(got.copy, p) ?? p, { text, rev: r.rev });
          else refused = true;
          if (r.ok) taken(p);
        } else if (f) {
          const r = await remote.remove(p, f.rev);
          if (r.ok) got.copy.delete(keyOf(got.copy, p)!);
          else refused = true;
          if (r.ok) taken(p);
        }
      }, 3);
      server = got.copy;
      cursor = got.cursor;
      await save();
      if (!refused) break;
      if (tries >= TRIES) throw new Error('Dropbox kept changing; will try again');
      // The Mac wrote one of those files first: merge with its version and try again.
      base = texts(got.copy);
      mine = target;
      got = await pull(cursor, got.copy);
    }
    // What was sent is in Dropbox now; anything written here during the round stays pending.
    for (const [p, text] of sent) if (pending.get(p) === text) pending.delete(p);
    for (const [p, text] of pending) if ((server.get(p)?.text ?? null) === text) pending.delete(p);
    await save();
    if (diff(before, local()).length) changed();
  }

  async function sync(): Promise<void> {
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        setStatus({ state: 'syncing', waiting: pending.size });
        try {
          await once();
          setStatus(pending.size ? { state: 'syncing', waiting: pending.size } : { state: 'synced', at: Date.now() });
        } catch (e) {
          const waiting = pending.size;
          if (e instanceof SignedOut) setStatus({ state: 'signed-out', waiting });
          else if (e instanceof TypeError || (typeof navigator !== 'undefined' && navigator.onLine === false)) setStatus({ state: 'offline', waiting });
          else setStatus({ state: 'error', waiting, error: e instanceof Error ? e.message : String(e) });
          again = false;
        }
      } while (again);
    })().finally(() => (running = null));
    return running;
  }

  const soon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => void sync(), WRITE_DELAY_MS);
  };

  return {
    path: async () => key,
    async read() {
      await load();
      // Show the newest there is, but don't keep the app waiting on a slow or missing connection,
      // unless there's nothing on the phone yet: then the first download is worth waiting for.
      if (cursor === null) await sync();
      else await Promise.race([sync(), new Promise((r) => setTimeout(r, READ_WAIT_MS))]);
      return [...local()];
    },
    async write(changes) {
      await load();
      for (const [p, text] of changes) {
        if (!syncable(p)) continue;
        if ((server.get(p)?.text ?? null) === text) pending.delete(p);
        else pending.set(p, text);
      }
      await save();
      soon();
    },
    reveal: async () => {},
    oldTodos: async () => null,
    imageUrl: (path) => remote.imageUrl(path),
    async saveImage(path, base64) {
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      await remote.putImage(path, new Blob([bytes]));
    },
    copyIn: async () => {},
    sync,
    status: () => status,
    onStatus(f) {
      listeners.add(f);
      return () => void listeners.delete(f);
    },
  };
}

/** A tiny IndexedDB key-value store. */
export function idbStore(name = 'jot'): Store {
  const db = new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open(name, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  const run = <T,>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest) =>
    db.then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const req = f(d.transaction('kv', mode).objectStore('kv'));
          req.onsuccess = () => resolve(req.result as T);
          req.onerror = () => reject(req.error);
        }),
    );
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    set: (k, v) => run<void>('readwrite', (s) => s.put(v, k)).then(() => undefined),
  };
}
