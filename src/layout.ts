/**
 * How wide the panes are. You set the sidebar and list widths (drag the lines between panes) and
 * whether the sidebar is minimised to its icons (⌘\); those are remembered. Desk starts as icons, since its places
 * are few and each has its own icon; Library starts open, since folder names need words. Desk and Library each keep their own sidebar
 * width: Desk starts as narrow as it goes, since it's a short list of places, and Library as wide as it goes, so
 * long note names in deep folders fit. When the window is too narrow for
 * all of that plus a readable note, panes make room in order: the list narrows to its minimum, then
 * the sidebar folds to its rail. Widen the window and they come back.
 */
import { useSyncExternalStore } from 'react';

export const SIDE = { min: 180, max: 320 };
export type Mode = 'desk' | 'library';
/** Each mode's sidebar width until you drag it. */
export const SIDE_DEF: Record<Mode, number> = { desk: SIDE.min, library: SIDE.max };
export const LIST = { min: 200, max: 400, def: 240 };
/** The note never gets narrower than this; panes give way instead. */
export const NOTE_MIN = 440;
/** The hairline between sidebar and content (the panes sit flush to the window's edges). */
const CHROME = 1;
/** The minimised sidebar: the window buttons at its top (about 60 px since macOS 26) with an even margin each side. */
export const railWidth = () => 92;
/** The narrowest the window can be: rail, list at its minimum, the note at its minimum. */
export const minWindow = () => CHROME + railWidth() + LIST.min + NOTE_MIN;

/** What's remembered: each mode's sidebar width and whether it's minimised, and the list's width. */
type Stored = { desk: number; library: number; list: number; rails: Record<Mode, boolean> };
/** Each mode's sidebar until you change it: Desk as icons, Library open. */
const RAIL_DEF: Record<Mode, boolean> = { desk: true, library: false };
/** What the panes go by: the stored widths, the mode on screen, its sidebar width and whether it's minimised. */
export type Saved = Stored & { mode: Mode; side: number; rail: boolean };
/** A new name when the defaults change, so widths dragged before then don't hold the new defaults back. */
const KEY = 'jot.panes';
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const sideOf = (v: unknown, m: Mode) => clamp(Number(v) || SIDE_DEF[m], SIDE.min, SIDE.max);

function load(): Stored {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Stored>;
    const rails = { desk: s.rails?.desk ?? RAIL_DEF.desk, library: s.rails?.library ?? RAIL_DEF.library };
    return { desk: sideOf(s.desk, 'desk'), library: sideOf(s.library, 'library'), list: clamp(Number(s.list) || LIST.def, LIST.min, LIST.max), rails };
  } catch {
    return { desk: SIDE_DEF.desk, library: SIDE_DEF.library, list: LIST.def, rails: { ...RAIL_DEF } };
  }
}

let stored = load();
let mode: Mode = 'desk';
const view = (): Saved => ({ ...stored, mode, side: stored[mode], rail: stored.rails[mode] });
let saved = view();
const subs = new Set<() => void>();
const changed = () => {
  saved = view();
  subs.forEach((f) => f());
};
export const layout = {
  get: () => saved,
  /** `side` and `rail` set the sidebar of the mode on screen. */
  set(p: { list?: number; side?: number; rail?: boolean }) {
    const { side, rail, ...rest } = p;
    stored = { ...stored, ...rest, ...(side === undefined ? {} : { [mode]: side }), ...(rail === undefined ? {} : { rails: { ...stored.rails, [mode]: rail } }) };
    try {
      localStorage.setItem(KEY, JSON.stringify(stored));
    } catch {
      /* not remembered: fine */
    }
    changed();
  },
  /** Which mode is on screen, so the sidebar takes that mode's width. */
  setMode(m: Mode) {
    if (m === mode) return;
    mode = m;
    changed();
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
