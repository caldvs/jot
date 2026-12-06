/**
 * Dragging pictures or documents over the window. The open note shows it can take them (a dashed blue outline
 * round the entry or note you're in) and a blue line at your cursor shows where they'll go; letting go anywhere
 * puts them there. A document (a PDF, say) is copied into attachments/ and linked as a file card. Anything else
 * (an app, a disk image), or no note open, gets a quiet grey outline saying why.
 */
import { EditorView } from '@codemirror/view';
import { useEffect, useState } from 'react';
import { beenIn, dropPosition, imagePrefixOf, lastEditor, showDropMark } from './MarkdownEditor';
import { droppable, insertFiles } from './editorPictures';
import { IMAGE_EXT } from './NoteImage';

type Box = { left: number; top: number; width: number; height: number };
type State = { ok: true; box: Box } | { ok: false; box: Box; why: string } | null;

/** The note editor a drop goes to: the one you were last in, else the open note's first. */
function targetEditor(): EditorView | null {
  const scope = document.querySelector('.editor-inner');
  if (!scope) return null;
  const last = lastEditor();
  if (last && scope.contains(last.dom)) return last;
  const el = scope.querySelector<HTMLElement>('.cm-editor');
  return el ? EditorView.findFromDOM(el) : null;
}

const boxOf = (el: Element, clip?: Element | null): Box => {
  const r = el.getBoundingClientRect();
  const c = clip?.getBoundingClientRect();
  const top = c ? Math.max(r.top, c.top) : r.top;
  const bottom = c ? Math.min(r.bottom, c.bottom) : r.bottom;
  return { left: r.left, top, width: r.width, height: Math.max(0, bottom - top) };
};

const pad = (b: Box, x: number, y: number): Box => ({ left: b.left - x, top: b.top - y, width: b.width + 2 * x, height: b.height + 2 * y });

/** Kinds of file a note takes, by type (names aren't known until the drop; the drop checks those too). */
const DOC_TYPE = /^(application\/(pdf|msword|rtf|zip|json|xml|vnd\.(openxmlformats|ms-|apple|oasis))|text\/|audio\/|video\/)/;

/** What's being dragged: how many files, whether they're all pictures, and whether a note takes them all. (WebKit may not say a file's type until the drop.) */
function dragged(dt: DataTransfer) {
  const files = [...dt.items].filter((i) => i.kind === 'file');
  return {
    count: files.length,
    pictures: files.every((i) => !i.type || i.type in IMAGE_EXT),
    fits: files.every((i) => !i.type || i.type in IMAGE_EXT || DOC_TYPE.test(i.type)),
  };
}

export function ImageDrop() {
  const [state, setState] = useState<State>(null);

  useEffect(() => {
    let view: EditorView | null = null;
    let hide = 0;
    const clear = () => {
      window.clearTimeout(hide);
      if (view) showDropMark(view, null);
      view = null;
      setState(null);
    };
    const isFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files');

    const over = (e: DragEvent) => {
      if (!isFiles(e) || !e.dataTransfer) return;
      e.preventDefault();
      // dragleave fires on every child; going quiet for a moment is the reliable "left the window".
      window.clearTimeout(hide);
      hide = window.setTimeout(clear, 150);
      const what = dragged(e.dataTransfer);
      const v = targetEditor();
      if (view && view !== v) showDropMark(view, null);
      view = v;
      const content = document.querySelector('.content');
      if (!v || !what.fits) {
        e.dataTransfer.dropEffect = 'none';
        if (v) showDropMark(v, null);
        const why = !what.fits ? 'Only pictures and documents can go in a note' : 'Open a note to add pictures and files';
        setState(content ? { ok: false, box: pad(boxOf(content), -8, -8), why } : null);
        return;
      }
      e.dataTransfer.dropEffect = 'copy';
      const n = what.count;
      const noun = what.pictures ? (n > 1 ? 'pictures' : 'picture') : n > 1 ? 'files' : 'file';
      showDropMark(v, { pos: dropPosition(v, beenIn(v)), label: n > 1 ? `Drop to add ${n} ${noun} here` : `Drop to add ${noun} here` });
      const scroller = v.dom.closest('.editor-scroll');
      const entry = v.dom.closest('.entry');
      // A recurring note's entry gets the outline; a one-off note's whole writing area does.
      setState({ ok: true, box: entry ? pad(boxOf(entry, scroller), 10, 8) : pad(boxOf(scroller ?? v.dom), -8, -8) });
    };

    const drop = (e: DragEvent) => {
      if (!isFiles(e) || !e.dataTransfer) return;
      // Ours, wherever it lands: the editor must never paste the file in as text, nor the webview open it.
      e.preventDefault();
      e.stopPropagation();
      const v = view ?? targetEditor();
      const files = [...e.dataTransfer.files].filter(droppable);
      const at = v ? dropPosition(v, beenIn(v)) : 0;
      clear();
      if (v && files.length) void insertFiles(v, files, at, imagePrefixOf(v));
    };

    window.addEventListener('dragover', over, true);
    window.addEventListener('drop', drop, true);
    window.addEventListener('dragend', clear, true);
    return () => {
      window.removeEventListener('dragover', over, true);
      window.removeEventListener('drop', drop, true);
      window.removeEventListener('dragend', clear, true);
      clear();
    };
  }, []);

  if (!state) return null;
  const { box } = state;
  return (
    <div
      className={state.ok ? 'drop-zone' : 'drop-zone no'}
      style={box}
      aria-hidden="true"
    >
      {!state.ok && <span>{state.why}</span>}
    </div>
  );
}
