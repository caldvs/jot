/**
 * Scrollbars show only while you scroll, like macOS with a trackpad: scrolling a pane marks it for a
 * moment and its scrollbar thumb appears; a second after you stop it goes again. Hovering the thumb
 * keeps it, so it can still be dragged. (A data attribute rather than a class, so React leaves it be.)
 */
const HIDE_AFTER = 1000;
const timers = new WeakMap<Element, number>();

export function scrollbarsOnScroll() {
  document.addEventListener(
    'scroll',
    (e) => {
      const el = e.target instanceof Element ? e.target : document.scrollingElement;
      if (!el) return;
      if (!el.hasAttribute('data-scrolling')) el.setAttribute('data-scrolling', '');
      window.clearTimeout(timers.get(el));
      timers.set(el, window.setTimeout(() => el.removeAttribute('data-scrolling'), HIDE_AFTER));
    },
    { capture: true, passive: true },
  );
}
