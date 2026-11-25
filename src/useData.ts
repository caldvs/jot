import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { folder } from './folder';
import { fromFiles, isEmptyFolder, toFiles, type Files } from './format';
import { fresh, loadLocal, saveLocal, type Data } from './store';
import { loadOwnTemplates } from './templates';
import { syncActions } from './actions';

/** Files Jot owns. Anything else in the folder (a README, attachments…) is never touched. */
const isJotFile = (p: string) =>
  p === 'todos.md' || /^(notes|people)\/[^/]+\.md$/.test(p) || /^recurring\/[^/]+\/[^/]+\.md$/.test(p) || /^\.jot\/[^/]+\.json$/.test(p);

/** Saves this long after the last change, so typing doesn't write a file per key. */
const SAVE_MS = 400;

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
    const next = toFiles(d);
    const changes: [string, string | null][] = [];
    for (const [p, text] of next) if (disk.current.get(p) !== text) changes.push([p, text]);
    for (const p of disk.current.keys()) if (isJotFile(p) && !next.has(p)) changes.push([p, null]);
    if (!changes.length) return;
    try {
      await folder.write(changes);
      for (const [p, text] of changes) text === null ? disk.current.delete(p) : disk.current.set(p, text);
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
        if (!live) return;
        loadOwnTemplates(files);
        disk.current = files;
        setSync({ folder: path, error: null });
        setRaw(isEmptyFolder(files) ? (loadLocal() ?? fresh()) : fromFiles(files));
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
        // Changed something while the files were being read (the click that brought the window back, say)?
        // Keep it: replacing the data now would lose it. It saves as usual, and the files show next time.
        if (timer.current !== undefined || latest.current !== before) return;
        loadOwnTemplates(files);
        const keys = new Set([...files.keys(), ...disk.current.keys()].filter(isJotFile));
        if ([...keys].every((p) => files.get(p) === disk.current.get(p))) return;
        disk.current = files;
        setRaw(isEmptyFolder(files) ? latest.current : fromFiles(files));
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
