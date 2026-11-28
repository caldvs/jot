/**
 * How wide the panes are. You set the sidebar and list widths (drag the lines between panes) and
 * whether the sidebar is minimised (⌘\); those are remembered. When the window is too narrow for
 * all of that plus a readable note, panes make room in order: the list narrows to its minimum, then
 * the sidebar folds to its rail. Widen the window and they come back.
 */
import { useSyncExternalStore } from 'react';

export const SIDE = { min: 180, max: 320, def: 248 };
export const LIST = { min: 220, max: 460, def: 300 };
/** The note never gets narrower than this; panes give way instead. */
export const NOTE_MIN = 440;
/** Window padding either side plus the line between sidebar and content. */
const CHROME = 30;
/** The minimised sidebar. The window buttons then sit in a strip above the panes, so it needn't fit them. */
export const railWidth = () => 56;
/** The narrowest the window can be: rail, list at its minimum, the note at its minimum. */
export const minWindow = () => CHROME + railWidth() + LIST.min + NOTE_MIN;

export type Saved = { side: number; list: number; rail: boolean };
const KEY = 'jot.layout';
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function load(): Saved {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Saved>;
    return { side: clamp(Number(s.side) || SIDE.def, SIDE.min, SIDE.max), list: clamp(Number(s.list) || LIST.def, LIST.min, LIST.max), rail: s.rail === true };
  } catch {
    return { side: SIDE.def, list: LIST.def, rail: false };
  }
}

let saved = load();
const subs = new Set<() => void>();
export const layout = {
  get: () => saved,
  set(p: Partial<Saved>) {
    saved = { ...saved, ...p };
    try {
      localStorage.setItem(KEY, JSON.stringify(saved));
    } catch {
      /* not remembered: fine */
    }
    subs.forEach((f) => f());
  },
  subscribe(f: () => void) {
    subs.add(f);
    return () => void subs.delete(f);
  },
};

const onResize = (f: () => void) => {
  window.addEventListener('resize', f);
  return () => window.removeEventListener('resize', f);
};

export type Fit = { side: number; list: number; rail: boolean; /** Folded only because the window is too narrow. */ auto: boolean; width: number };

/**
 * What the panes actually get in a window this wide. `hasList` says whether the view on screen has a list beside the
 * note (Meetings, People): without one (a note in Notes, whose notes are in the sidebar's tree) there's nothing to
 * make room for, and the sidebar only folds once the note itself would get too narrow.
 */
export function fit(s: Saved, width: number, hasList = true): Fit {
  const R = railWidth();
  const room = width - CHROME - NOTE_MIN;
  if (!hasList) {
    if (s.rail) return { side: R, list: s.list, rail: true, auto: false, width };
    if (room >= s.side) return { side: s.side, list: s.list, rail: false, auto: false, width };
    return { side: R, list: s.list, rail: true, auto: true, width };
  }
  if (s.rail) return { side: R, list: clamp(room - R, LIST.min, s.list), rail: true, auto: false, width };
  if (room >= s.side + s.list) return { side: s.side, list: s.list, rail: false, auto: false, width };
  if (room >= s.side + LIST.min) return { side: s.side, list: room - s.side, rail: false, auto: false, width };
  return { side: R, list: clamp(room - R, LIST.min, s.list), rail: true, auto: true, width };
}

/**
 * `cap` is the list's own width. The page sizes the list with CSS from it (see `.note-list` in styles.css), the same
 * sum `fit` does, so the list keeps up with the window as it's resized rather than following a frame behind.
 */
export function useLayout(hasList = true): Fit & { cap: number } {
  const s = useSyncExternalStore(layout.subscribe, layout.get);
  const width = useSyncExternalStore(onResize, () => window.innerWidth);
  return { ...fit(s, width, hasList), cap: s.list };
}

/** Widest the list can be dragged with the sidebar as it is. */
export const maxList = (f: Fit) => clamp(f.width - CHROME - f.side - NOTE_MIN, LIST.min, LIST.max);
