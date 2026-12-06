/** Pictures in a note: an image line drawn as the picture, the drop marker, and pasting or dropping images in. */
import { EditorState, StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { createRoot, type Root } from 'react-dom/client';
import { IMAGE_EXT, IMAGE_LINE, imageFiles, NoteImage, saveImages } from './NoteImage';
import { prefixRange } from './liveMarkdown';
import { linkTo, OPENABLE } from './fileLinks';
import { folder } from './folder';

class ImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return o.src === this.src && o.alt === this.alt;
  }
  toDOM(view: EditorView) {
    const el = document.createElement('div');
    el.className = 'md-image';
    // Clicking the picture opens it; it doesn't move the cursor into the text.
    el.addEventListener('mousedown', (e) => e.preventDefault());
    const root = createRoot(el);
    const remove = () => {
      const line = view.state.doc.lineAt(view.posAtDOM(el));
      const to = Math.min(line.to + 1, view.state.doc.length);
      view.dispatch({ changes: { from: line.from > 0 && to === line.to ? line.from - 1 : line.from, to } });
    };
    root.render(<NoteImage src={this.src} alt={this.alt} onRemove={remove} />);
    roots.set(el, root);
    return el;
  }
  destroy(el: HTMLElement) {
    const root = roots.get(el);
    roots.delete(el);
    // Not while React may be rendering.
    setTimeout(() => root?.unmount());
  }
  ignoreEvent() {
    return true;
  }
}
const roots = new WeakMap<HTMLElement, Root>();

const decodeSrc = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

/**
 * Image lines show as the picture, always; the cursor steps over it as one piece, and × or Backspace
 * on the line below removes it. Block widgets have to come from a state field.
 */
function pictureDecos(state: EditorState): DecorationSet {
  const out: Range<Decoration>[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const m = IMAGE_LINE.exec(line.text);
    if (!m) continue;
    const widget = new ImageWidget(decodeSrc(m[2]), m[1]);
    out.push(Decoration.replace({ widget, block: true }).range(line.from, line.to));
  }
  return Decoration.set(out);
}

export const pictures = StateField.define<DecorationSet>({
  create: (state) => pictureDecos(state),
  update: (v, tr) => (tr.docChanged ? pictureDecos(tr.state) : v),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});

/** Saves pasted or dropped images and puts each on its own line at `at`. */
export async function insertImages(view: EditorView, files: File[], at: number, prefix: string) {
  insertLines(view, await saveImages(files, prefix), at);
}

/**
 * Dropped or picked files: pictures as pictures, and documents (a PDF, a spreadsheet…) copied into attachments/ and
 * linked, each on its own line, so it shows as a file card (see fileView.ts). Other kinds of file are left out.
 */
export async function insertFiles(view: EditorView, files: File[], at: number, prefix: string) {
  const f = folder;
  if (!f) return;
  const pictures = files.filter((x) => x.type in IMAGE_EXT);
  const docs = files.filter((x) => !pictures.includes(x) && droppable(x));
  const lines = [
    ...(await saveImages(pictures, prefix)),
    ...(await Promise.all(docs.map(async (file) => linkTo(await f.saveAttachment(file.name, await toBase64(file)), '', file.name)))),
  ];
  insertLines(view, lines, at);
}

/** A file that can go in a note: a picture, or a document Jot will open (not an app or a script). */
export const droppable = (file: { name: string; type: string }) => file.type in IMAGE_EXT || OPENABLE.has(file.name.split('.').pop()!.toLowerCase());

async function toBase64(file: File) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let bin = '';
  for (let j = 0; j < bytes.length; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
  return btoa(bin);
}

/** Puts markdown lines (pictures, file links) at `at`, each on its own line, with a ring round them for a moment. */
export function insertLines(view: EditorView, lines: string[], at: number) {
  if (!lines.length) return;
  const doc = view.state.doc;
  const pos = Math.min(at, doc.length);
  const line = doc.lineAt(pos);
  // Own lines, and a line after the last one to carry on writing in.
  const lead = pos > line.from ? '\n' : '';
  const insert = lead + lines.join('\n') + (pos < line.to || pos === doc.length ? '\n' : '');
  view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length }, scrollIntoView: true });
  view.focus();
  flashPictures(view, pos + lead.length, pos + lead.length + lines.join('\n').length);
}

/** A short blue ring round pictures that just arrived. */
function flashPictures(view: EditorView, from: number, to: number) {
  requestAnimationFrame(() => {
    for (const el of view.contentDOM.querySelectorAll('.md-image, .md-file.card')) {
      if (!(el instanceof HTMLElement)) continue;
      let at: number;
      try {
        at = view.posAtDOM(el);
      } catch {
        continue;
      }
      if (at < from || at > to) continue;
      el.classList.add('just-added');
      setTimeout(() => el.classList.remove('just-added'), 1400);
    }
  });
}

/**
 * Where a dropped picture goes: at the cursor (before a heading's or list's hidden "## ", never inside it),
 * or at the end if you haven't been in this editor yet.
 */
export function dropPosition(view: EditorView, beenHere: boolean) {
  const { state } = view;
  if (!beenHere) return state.doc.length;
  const head = state.selection.main.head;
  const line = state.doc.lineAt(head);
  const pre = prefixRange(line);
  return pre && head <= pre[1] ? line.from : head;
}

/** While a picture is dragged over the window: the blue line in the text where it will land. */
const setDropMark = StateEffect.define<{ pos: number; label: string } | null>();
class DropMarkWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }
  eq(o: DropMarkWidget) {
    return o.label === this.label;
  }
  toDOM() {
    const el = document.createElement('span');
    el.className = 'drop-land';
    el.setAttribute('aria-hidden', 'true');
    const tag = document.createElement('span');
    tag.textContent = this.label;
    el.append(tag);
    return el;
  }
  ignoreEvent() {
    return true;
  }
}
export const dropMark = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(v, tr) {
    for (const e of tr.effects)
      if (e.is(setDropMark)) v = e.value ? Decoration.set(Decoration.widget({ widget: new DropMarkWidget(e.value.label), side: 1 }).range(e.value.pos)) : Decoration.none;
    return tr.docChanged ? v.map(tr.changes) : v;
  },
  provide: (f) => EditorView.decorations.from(f),
});
/** Shows (or, with null, clears) the landing line in this editor. */
export function showDropMark(view: EditorView, mark: { pos: number; label: string } | null) {
  const cur = view.state.field(dropMark, false);
  if (!cur) return;
  if (!mark && cur.size === 0) return;
  view.dispatch({ effects: mark ? [setDropMark.of(mark), EditorView.scrollIntoView(mark.pos, { y: 'nearest', yMargin: 60 })] : setDropMark.of(null) });
}

export function imageInput(prefix: { current: string }) {
  return [
    pictures,
    dropMark,
    EditorView.domEventHandlers({
      paste(e, view) {
        const files = imageFiles(e.clipboardData?.items);
        if (!files.length) return false;
        e.preventDefault();
        insertImages(view, files, view.state.selection.main.head, prefix.current);
        return true;
      },
      // Dropped files are handled for the whole window (ImageDrop); never let the editor paste them in as text.
      drop(e) {
        if (!e.dataTransfer?.types.includes('Files')) return false;
        e.preventDefault();
        return true;
      },
    }),
  ];
}

