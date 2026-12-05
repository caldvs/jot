import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { folder } from './folder';
import { fromFiles, isEmptyFolder, toFiles, type Files } from './format';
import { fresh, loadLocal, saveLocal, type Data } from './store';
import { loadOwnTemplates } from './templates';
import { syncActions } from './actions';
import { mergeData } from './merge';
import { bringInPictures } from './bringInPictures';

/** Files Jot owns (notes in Notes can be folders deep under pages/). Anything else in the folder (a README, attachments…) is never touched. */
const isJotFile = (p: string) =>
  p === 'todos.md' || /^(notes|people)\/[^/]+\.md$/.test(p) || /^recurring\/[^/]+\/[^/]+\.md$/.test(p) || /^pages\/(?:[^/]+\/)*[^/]+\.md$/.test(p) || /^scratch\/[^/]+\.md$/.test(p) || /^whiteboards\/[^/]+\.md$/.test(p) || /^\.jot\/[^/]+\.json$/.test(p);

/** Saves this long after the last change, so typing doesn't write a file per key. */
const SAVE_MS = 400;

let picturesTurn: Promise<void> = Promise.resolve();

/**
 * Copies pictures that notes link from outside the folder (Notion and Obsidian imports) into attachments/, and
 * writes those notes with their new links. `files` is updated to match. Never stops a load: on failure it just
 * tries again next time.
 */
function withPicturesIn(files: Files) {
  // One pass at a time: two at once (the load and a refocus) could each copy the same picture.
  const turn = picturesTurn.then(() => picturesPass(files));
  picturesTurn = turn;
  return turn;
}
async function picturesPass(files: Files) {
  if (!folder) return;
  try {
    const changes = await bringInPictures(files, folder.bringIn);
    if (!changes.length) return;
    await folder.write(changes);
    for (const [p, text] of changes) files.set(p, text);
  } catch {
    /* next time */
  }
}

export type SyncState = { folder: string | null; error: string | null };

/**
 * The app's data, kept in the Jot folder as markdown (see format.ts).
 * Loads it on start, saves changes shortly after they happen, and picks up edits made in other apps
 * whenever the window comes back into focus, and each minute while it's in the background (so reminders
 * set elsewhere still go off). Without a folder (a plain built page) it uses local storage.
 */
export function useData(): [Data | null, Dispatch<SetStateAction<Data>>, SyncState] {
  const [data, setRaw] = useState<Data | null>(() => (folder ? null : (loadLocal() ?? fresh())));
  const [sync, setSync] = useState<SyncState>({ folder: null, error: null });
  /** What's on disk, as far as Jot knows: the last read or write. */
  const disk = useRef<Files>(new Map());
  /** The same, as data: what this window's changes are changes to (see merge.ts). */
  const base = useRef<Data | null>(null);
  const timer = useRef<number>();
  const latest = useRef<Data | null>(null);
  latest.current = data;

  const setData: Dispatch<SetStateAction<Data>> = useCallback(
    // Every change also keeps meeting notes and their actions in step (see actions.ts).
    (u) => setRaw((d) => (d ? syncActions(d, typeof u === 'function' ? (u as (d: Data) => Data)(d) : u) : d)),
    [],
  );

  const save = useCallback(async () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    const d = latest.current;
    if (!folder || !d) return;
    const changesFrom = (files: Files, data: Data) => {
      const next = toFiles(data);
      const out: [string, string | null][] = [];
      for (const [p, text] of next) if (files.get(p) !== text) out.push([p, text]);
      for (const p of files.keys()) if (isJotFile(p) && !next.has(p)) out.push([p, null]);
      return out;
    };
    if (!changesFrom(disk.current, d).length) return;
    try {
      // Another app (another Jot, Obsidian, a sync) may have changed the folder since Jot last looked. Writing
      // over that would lose it, so look first and, if anything changed, put both sets of changes together.
      const now: Files = new Map(await folder.read());
      // Changed again while reading? That change saves next (its own timer is already set).
      if (latest.current !== d) return;
      const moved = [...new Set([...now.keys(), ...disk.current.keys()])].some((p) => isJotFile(p) && now.get(p) !== disk.current.get(p));
      const merged = moved ? mergeData(base.current ?? fromFiles(disk.current), d, fromFiles(now)) : d;
      if (moved) loadOwnTemplates(now);
      const changes = changesFrom(now, merged);
      if (changes.length) await folder.write(changes);
      for (const [p, text] of changes) text === null ? now.delete(p) : now.set(p, text);
      disk.current = now;
      base.current = merged;
      // Show what came in from elsewhere, on top of anything changed in this window since.
      if (merged !== d) setRaw((cur) => (!cur || cur === d ? merged : mergeData(d, cur, merged)));
      setSync((s) => (s.error ? { ...s, error: null } : s));
    } catch (e) {
      setSync((s) => ({ ...s, error: String(e) }));
    }
  }, []);

  // Load: from the folder, or (first run) bring over what was in local storage.
  useEffect(() => {
    if (!folder) return;
    let live = true;
    (async () => {
      try {
        const [path, list] = await Promise.all([folder!.path(), folder!.read()]);
        const files: Files = new Map(list);
        await withPicturesIn(files);
        if (!live) return;
        loadOwnTemplates(files);
        disk.current = files;
        // One reading for both, so things without an id in their file get the same made-up id in each.
        const read = fromFiles(files);
        base.current = read;
        setSync({ folder: path, error: null });
        setRaw(isEmptyFolder(files) ? (loadLocal() ?? fresh()) : read);
      } catch (e) {
        if (live) setSync({ folder: null, error: `Couldn't open the Jot folder: ${e}` });
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  // Save shortly after each change; right away when the window loses focus.
  useEffect(() => {
    if (!data) return;
    if (!folder) return saveLocal(data);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(save, SAVE_MS);
  }, [data, save]);

  useEffect(() => {
    if (!folder) return;
    const onBlur = () => timer.current !== undefined && save();
    // Back in the window: if the files changed elsewhere (Obsidian, Finder, a sync), show that.
    // Also checked each minute while Jot is in the background or hidden, so reminders added elsewhere reach it.
    const onFocus = async () => {
      if (timer.current !== undefined) return;
      const before = latest.current;
      try {
        const files: Files = new Map(await folder!.read());
        await withPicturesIn(files);
        // Changed something while the files were being read (the click that brought the window back, say)?
        // Keep it: replacing the data now would lose it. It saves as usual, and the files show next time.
        if (timer.current !== undefined || latest.current !== before) return;
        loadOwnTemplates(files);
        const keys = new Set([...files.keys(), ...disk.current.keys()].filter(isJotFile));
        if ([...keys].every((p) => files.get(p) === disk.current.get(p))) return;
        disk.current = files;
        const read = fromFiles(files);
        base.current = read;
        setRaw(isEmptyFolder(files) ? latest.current : read);
      } catch {
        /* try again next time */
      }
    };
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeunload', onBlur);
    const poll = window.setInterval(() => !document.hasFocus() && void onFocus(), 60_000);
    return () => {
      window.clearInterval(poll);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('beforeunload', onBlur);
    };
  }, [save]);

  return [data, setData, sync];
}
