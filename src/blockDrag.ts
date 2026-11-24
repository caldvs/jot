/**
 * Every element of a note is a block you can move. Once you're editing a note (its text has the cursor,
 * or it's the meeting entry you clicked), hovering an element shows a ⋮⋮ grip in the margin; hovering the
 * grip tints the whole element. Drag it to move the element; a blue line shows where it'll land.
 * An element is a line, a heading (its line alone), a whole table, a list item with the lines indented
 * under it, or a ``` code block. In the file it's just the lines moving.
 * ⌥⌘↑ and ⌥⌘↓ move the element the cursor is in, for when dragging is fiddly.
 */
import type { EditorState } from '@codemirror/state';
import { EditorView, keymap, ViewPlugin, type ViewUpdate } from '@codemirror/view';

type Block = { from: number; to: number }; // from: first line's start; to: last line's end

const HEADING = /^(#{1,6}) /;
const FENCE = /^\s*(```|~~~)/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const indentOf = (text: string) => /^\s*/.exec(text)![0].length;

/** The block a line belongs to, starting at that line. */
export function blockAt(state: EditorState, lineNo: number): Block {
  const doc = state.doc;
  const first = doc.line(lineNo);
  let last = lineNo;
  if (HEADING.test(first.text)) {
    // A heading is its own line: it moves alone, like any other line.
  } else if (TABLE_ROW.test(first.text)) {
    // A table moves whole: every row down to the last.
    while (last < doc.lines && TABLE_ROW.test(doc.line(last + 1).text)) last++;
  } else if (FENCE.test(first.text)) {
    while (last < doc.lines && !FENCE.test(doc.line(last + 1).text)) last++;
    if (last < doc.lines) last++;
  } else if (/^\s*([-*+]|\d+[.)]) /.test(first.text)) {
    // A list item with the lines indented under it.
    const base = indentOf(first.text);
    while (last < doc.lines) {
      const t = doc.line(last + 1).text;
      if (!t.trim() || indentOf(t) <= base) break;
      last++;
    }
  }
  // Trailing blank lines stay where they are.
  while (last > lineNo && !doc.line(last).text.trim()) last--;
  return { from: first.from, to: doc.line(last).to };
}

/** Moves block `b` so it starts at line-start `target` (or after the last line, if target is the doc's length). */
export function moveBlock(view: EditorView, b: Block, target: number) {
  const doc = view.state.doc;
  if (target >= b.from && target <= b.to + 1) return; // onto itself
  const text = doc.sliceString(b.from, b.to);
  const del = b.to < doc.length ? { from: b.from, to: b.to + 1 } : b.from > 0 ? { from: b.from - 1, to: b.to } : null;
  if (!del) return;
  const ins = target >= doc.length ? { from: doc.length, insert: `\n${text}` } : { from: target, insert: `${text}\n` };
  const changes = view.state.changes([del, ins]);
  // The cursor goes to the start of the moved block.
  const anchor = changes.mapPos(ins.from, -1) + (ins.from >= doc.length ? 1 : 0);
  view.dispatch({ changes, selection: { anchor }, userEvent: 'move.drop' });
}

/** A drop target's size: the element there. */
const unitAt = blockAt;

const startsCache = new WeakMap<EditorState, number[]>();
/** The lines that start an element, top to bottom. */
export function blockStarts(state: EditorState): number[] {
  const cached = startsCache.get(state);
  if (cached) return cached;
  const out: number[] = [];
  for (let n = 1; n <= state.doc.lines; ) {
    if (!state.doc.line(n).text.trim()) {
      n++;
      continue;
    }
    out.push(n);
    n = state.doc.lineAt(unitAt(state, n).to).number + 1;
  }
  startsCache.set(state, out);
  return out;
}
/** The block start at or above a line (0 if none: blank lines at the top). */
const startFor = (state: EditorState, lineNo: number) => blockStarts(state).filter((n) => n <= lineNo).pop() ?? 0;

/** Moves the block the cursor is in up or down past its neighbour. */
export function nudge(view: EditorView, dir: -1 | 1) {
  const { state } = view;
  const n = startFor(state, state.doc.lineAt(state.selection.main.head).number);
  if (!n) return true;
  const b = blockAt(state, n);
  const starts = blockStarts(state);
  if (dir < 0) {
    const prev = starts.filter((m) => m < n).pop();
    if (prev) moveBlock(view, b, state.doc.line(prev).from);
  } else {
    const next = starts.find((m) => state.doc.line(m).from > b.to);
    if (next) {
      const u = unitAt(state, next);
      moveBlock(view, b, u.to >= state.doc.length ? state.doc.length : u.to + 1);
    }
  }
  return true;
}

export const moveBlockKeys = keymap.of([
  { key: 'Mod-Alt-ArrowUp', run: (v) => nudge(v, -1) },
  { key: 'Mod-Alt-ArrowDown', run: (v) => nudge(v, 1) },
]);

const GRIP = `<svg viewBox="0 0 14 14" width="14" height="14" fill="currentColor" aria-hidden="true">${[3, 7, 11].map((y) => `<circle cx="5" cy="${y}" r="1.2"/><circle cx="9" cy="${y}" r="1.2"/>`).join('')}</svg>`;

/** How far left of the text the grip sits (its 18px button, then 4px to the text). */
const GRIP_GUTTER = 22;

export const blockHandles = ViewPlugin.fromClass(
  class {
    handle: HTMLDivElement;
    drop: HTMLDivElement;
    /** A soft tint over the whole element while you hover its grip. */
    hilite: HTMLDivElement;
    /** The line the handle is showing for. */
    line = 0;
    hideTimer = 0;
    dragging: { block: Block; ghost: HTMLDivElement; target: number | null } | null = null;

    constructor(readonly view: EditorView) {
      this.handle = document.createElement('div');
      this.handle.className = 'blk-handle';
      this.handle.innerHTML = `<button type="button" class="blk-grip" title="Drag to move" aria-label="Drag to move">${GRIP}</button>`;
      this.drop = document.createElement('div');
      this.drop.className = 'blk-drop';
      this.hilite = document.createElement('div');
      this.hilite.className = 'blk-hilite';
      view.dom.append(this.hilite, this.handle, this.drop);
      // On the window, not the editor: the grip's gutter sits outside the text, and hovering there
      // should bring the grip up just as hovering the line does.
      window.addEventListener('mousemove', this.onHover, { passive: true });
      this.handle.addEventListener('mouseenter', () => {
        this.keep();
        this.showHilite();
      });
      this.handle.addEventListener('mouseleave', () => this.hilite.classList.remove('on'));
      this.handle.addEventListener('mousedown', (e) => e.preventDefault());
      this.handle.querySelector('.blk-grip')!.addEventListener('mousedown', this.onGrab as EventListener);
    }

    update(u: ViewUpdate) {
      if (u.focusChanged && !this.dragging && !this.editing()) return this.hide();
      // Layout can't be read mid-update: put the grip back in place once the editor has measured.
      if (!this.dragging && this.line) this.view.requestMeasure({ key: this, read: () => this.line && !this.dragging && this.place(this.line) });
    }

    /** Only the note you're editing shows grips: its text has the cursor, or it's the meeting entry you picked. */
    editing() {
      return this.view.hasFocus || !!this.view.dom.closest('.entry.selected');
    }

    showHilite() {
      const { view } = this;
      if (!this.line || this.dragging) return;
      const b = blockAt(view.state, this.line);
      const box = view.dom.getBoundingClientRect();
      const content = view.contentDOM.getBoundingClientRect();
      const top = view.documentTop - box.top + view.lineBlockAt(b.from).top;
      const bottom = view.documentTop - box.top + view.lineBlockAt(b.to).bottom;
      Object.assign(this.hilite.style, { top: `${top - 2}px`, height: `${bottom - top + 4}px`, left: `${content.left - box.left - 6}px`, width: `${content.width + 12}px` });
      this.hilite.classList.add('on');
    }

    destroy() {
      this.handle.remove();
      this.drop.remove();
      this.hilite.remove();
      window.removeEventListener('mousemove', this.onHover);
      window.clearTimeout(this.hideTimer);
      this.endDrag();
    }

    /** The document line under a point on screen (or null outside the text). */
    lineAtY(y: number) {
      const { view } = this;
      const rect = view.contentDOM.getBoundingClientRect();
      if (y < rect.top || y > rect.bottom) return null;
      return view.state.doc.lineAt(view.lineBlockAtHeight(y - view.documentTop).from);
    }

    /** Puts the handle beside a line's first row. */
    place(lineNo: number) {
      const { view } = this;
      if (lineNo > view.state.doc.lines) return this.hide();
      const line = view.state.doc.line(lineNo);
      const at = view.coordsAtPos(line.from, 1) ?? view.coordsAtPos(line.from);
      if (!at) return this.hide();
      const box = view.dom.getBoundingClientRect();
      const content = view.contentDOM.getBoundingClientRect();
      this.line = lineNo;
      this.handle.style.top = `${(at.top + at.bottom) / 2 - box.top - 11}px`;
      // In the sheet's left margin (28px), clear of its edge: there's no "+" any more, since Return
      // and clicking below the text already add a line.
      this.handle.style.left = `${content.left - box.left - GRIP_GUTTER}px`;
      this.handle.classList.add('on');
    }

    hide() {
      this.line = 0;
      this.handle.classList.remove('on');
      this.hilite.classList.remove('on');
    }

    /** Is the pointer over the text, or the gutter left of it where the grip sits? */
    overNote(e: MouseEvent) {
      const box = this.view.dom.getBoundingClientRect();
      const content = this.view.contentDOM.getBoundingClientRect();
      return e.clientX >= content.left - GRIP_GUTTER - 6 && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom;
    }

    onHover = (e: MouseEvent) => {
      if (this.dragging) return;
      if (this.handle.contains(e.target as Node)) return this.keep();
      if (!this.overNote(e)) return this.onLeave();
      this.keep();
      if (!this.editing()) return this.hide();
      const line = this.lineAtY(e.clientY);
      if (!line) return;
      // The handle sits on the line that starts the block (a list item, not its indented lines).
      const n = startFor(this.view.state, line.number);
      if (!n || !line.text.trim()) return this.hide();
      if (n !== this.line) this.place(n);
    };

    /** Cancels a pending hide. */
    keep() {
      window.clearTimeout(this.hideTimer);
      this.hideTimer = 0;
    }

    onLeave = () => {
      // A moment's grace, started once (not on every move), so a quick pass over the edge doesn't flicker.
      if (!this.line || this.hideTimer) return;
      this.hideTimer = window.setTimeout(() => {
        this.hideTimer = 0;
        this.hide();
      }, 250);
    };

    onGrab = (e: MouseEvent) => {
      if (e.button !== 0 || !this.line) return;
      e.preventDefault();
      e.stopPropagation();
      this.hilite.classList.remove('on');
      const { view } = this;
      const block = blockAt(view.state, this.line);
      // A lifted copy of the block follows the pointer.
      const ghost = document.createElement('div');
      ghost.className = 'blk-ghost';
      const first = view.state.doc.lineAt(block.from).text.replace(/^(#{1,6} |\s*[-*+] \[[ xX]\] |\s*[-*+] |\s*\d+[.)] |> ?)/, '');
      const more = view.state.doc.lineAt(block.to).number - view.state.doc.lineAt(block.from).number;
      ghost.textContent = first || ' ';
      if (more) ghost.dataset.more = `+${more} more`;
      document.body.append(ghost);
      this.dragging = { block, ghost, target: null };
      this.handle.classList.add('dragging');
      document.body.classList.add('blk-moving');
      // Fade the lines being moved.
      for (let n = view.state.doc.lineAt(block.from).number; n <= view.state.doc.lineAt(block.to).number; n++) {
        const dom = view.domAtPos(view.state.doc.line(n).from).node;
        (dom instanceof HTMLElement ? dom : dom.parentElement)?.closest('.cm-line')?.classList.add('blk-src');
      }
      this.onDrag(e);
      window.addEventListener('mousemove', this.onDrag);
      window.addEventListener('mouseup', this.onDrop);
      window.addEventListener('keydown', this.onKey);
    };

    onDrag = (e: MouseEvent) => {
      const d = this.dragging;
      if (!d) return;
      const { view } = this;
      d.ghost.style.left = `${e.clientX + 14}px`;
      d.ghost.style.top = `${e.clientY - 14}px`;
      // Scroll when held near the top or bottom of the note.
      const scroller = view.dom.closest('.editor-scroll');
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        if (e.clientY < r.top + 40) scroller.scrollTop -= 12;
        else if (e.clientY > r.bottom - 40) scroller.scrollTop += 12;
      }
      const content = view.contentDOM.getBoundingClientRect();
      const y = Math.max(content.top + 1, Math.min(content.bottom - 1, e.clientY));
      const line = this.lineAtY(y);
      if (!line) return;
      // Snap to the edges of whole blocks: above the hovered block, or below it in its lower half.
      const n = startFor(view.state, line.number) || 1;
      const b = unitAt(view.state, n);
      const top = view.coordsAtPos(b.from, 1);
      const bottom = view.coordsAtPos(b.to, -1);
      if (!top || !bottom) return;
      const below = y > (top.top + bottom.bottom) / 2;
      const target = below ? (b.to >= view.state.doc.length ? view.state.doc.length : b.to + 1) : b.from;
      const onItself = target >= d.block.from && target <= d.block.to + 1;
      d.target = onItself ? null : target;
      const box = view.dom.getBoundingClientRect();
      this.drop.style.top = `${(below ? bottom.bottom : top.top) - box.top - 1}px`;
      this.drop.style.left = `${content.left - box.left}px`;
      this.drop.style.width = `${content.width}px`;
      this.drop.classList.toggle('on', !onItself);
    };

    onDrop = () => {
      const d = this.dragging;
      this.endDrag();
      if (d && d.target !== null) moveBlock(this.view, d.block, d.target);
    };

    onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') this.endDrag();
    };

    endDrag() {
      const d = this.dragging;
      this.dragging = null;
      window.removeEventListener('mousemove', this.onDrag);
      window.removeEventListener('mouseup', this.onDrop);
      window.removeEventListener('keydown', this.onKey);
      if (!d) return;
      d.ghost.remove();
      this.drop.classList.remove('on');
      this.handle.classList.remove('dragging');
      document.body.classList.remove('blk-moving');
      this.view.dom.querySelectorAll('.blk-src').forEach((el) => el.classList.remove('blk-src'));
      this.hide();
    }
  },
);
