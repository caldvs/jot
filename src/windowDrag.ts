/**
 * Moving the window, like a Mac app: press on any empty part of the top bar of each pane, or on the
 * sidebar's empty space, and drag. Double-click there zooms the window, as a title bar does.
 * Buttons, fields, to-dos and note cards keep working as usual.
 */
type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown>; metadata?: { currentWindow?: { label?: string } } };

/** How far down from the top of the window counts as the title bar, in every pane. */
const TITLE_BAR_PX = 56;
/** Places that are window chrome all the way down, not just at the top. */
const CHROME = '.lights, .sidebar, .page-head, .editor-bar, .note-list-head, .note-group';
/** Things you press to use, never to move the window. */
const INTERACTIVE =
  'button, input, textarea, select, a, label, [role="button"], [role="radio"], [contenteditable], .todo, .note-card, .datepicker, .toast, .filters, .suggest, .import-card, .tag, .note-image, .lightbox, .fmt-menu, .fmt-float, .blk-handle, .people-pop, .pane-divider, .tags-pop';

export function enableWindowDrag(t: Internals) {
  const label = t.metadata?.currentWindow?.label ?? 'main';
  const isHandle = (e: MouseEvent) => {
    const el = e.target as Element | null;
    if (!el || e.button !== 0 || el.closest(INTERACTIVE)) return false;
    return e.clientY <= TITLE_BAR_PX || !!el.closest(CHROME);
  };
  window.addEventListener('mousedown', (e) => {
    if (!isHandle(e)) return;
    e.preventDefault();
    if (e.detail === 2) t.invoke('plugin:window|toggle_maximize', { label }).catch(() => {});
    else t.invoke('plugin:window|start_dragging', { label }).catch(() => {});
  });
}
