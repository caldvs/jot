/**
 * Opening Jot: an empty skeleton of the app (sidebar, heading, rows, softly shimmering) shows the moment the window
 * opens, drawn by index.html before anything else, and fades away here once the space has loaded, so you see shapes
 * rather than a blank window, then your things. A click or a key takes it away at once.
 */
const KEY = 'jot.opening';
/** Long enough to read as a deliberate moment rather than a flash; never longer than loading takes. */
const AT_LEAST_MS = 450;
const FADE_MS = 350;

/** On unless turned off from the palette (kept per Mac). */
export const openingOn = () => localStorage.getItem(KEY) !== 'off';
export const setOpening = (on: boolean) => localStorage.setItem(KEY, on ? 'on' : 'off');

const skeleton = () => document.getElementById('jot-skeleton');
let timer = 0;

function hide() {
  clearTimeout(timer);
  const el = skeleton();
  if (!el || el.classList.contains('out')) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), FADE_MS);
}

function hideAfter(ms: number) {
  clearTimeout(timer);
  timer = window.setTimeout(hide, ms);
  window.addEventListener('mousedown', hide, { once: true, capture: true });
  window.addEventListener('keydown', hide, { once: true, capture: true });
}

export function startOpening() {
  if (!skeleton()) return;
  const shown = performance.now();
  // The space has drawn (Spaces.tsx says so): fade, after a moment if it loaded very fast.
  window.addEventListener('jot:space-ready', () => hideAfter(Math.max(0, AT_LEAST_MS - (performance.now() - shown))), { once: true });
  // Never left up, whatever happens.
  hideAfter(6000);
}

/** Shows it again over the window as it is (from the palette), to see it. */
export function replayOpening() {
  (window as unknown as { jotSkeleton?: () => void }).jotSkeleton?.();
  // Not the key or click that ran this: listen from the next turn on.
  setTimeout(() => hideAfter(1100), 0);
}
