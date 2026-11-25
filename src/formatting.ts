/**
 * Formatting for note text: what the toolbar, the bar over selected text and the keyboard shortcuts do.
 * Everything writes plain markdown, so the files stay readable anywhere:
 *   Title / Heading / Subheading → "# " / "## " / "### ",  Quote → "> ",  Code → a ``` block,
 *   bold **…**, italic _…_, strike ~~…~~, highlight ==…== (Bear and Obsidian read it), underline <u>…</u>,
 *   lists "- ", "1. ", "- [ ] ".
 */
import { startCompletion } from '@codemirror/autocomplete';
import { redo as redoCmd, undo as undoCmd } from '@codemirror/commands';
import type { EditorState, Line } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

export type BlockStyle = 'title' | 'heading' | 'subheading' | 'body' | 'quote' | 'code';
export const BLOCK_STYLES: { id: BlockStyle; label: string; prefix: string; keys: string }[] = [
  { id: 'title', label: 'Title', prefix: '# ', keys: '⌥⌘1' },
  { id: 'heading', label: 'Heading', prefix: '## ', keys: '⌥⌘2' },
  { id: 'subheading', label: 'Subheading', prefix: '### ', keys: '⌥⌘3' },
  { id: 'body', label: 'Body', prefix: '', keys: '⌥⌘0' },
  { id: 'quote', label: 'Quote', prefix: '> ', keys: '' },
  { id: 'code', label: 'Code', prefix: '', keys: '' },
];

export type ListKind = 'bullet' | 'number' | 'task';
export type Mark = 'bold' | 'italic' | 'underline' | 'strike' | 'highlight';
export const MARKS: Record<Mark, [string, string]> = {
  bold: ['**', '**'],
  italic: ['_', '_'],
  underline: ['<u>', '</u>'],
  strike: ['~~', '~~'],
  highlight: ['==', '=='],
};

const BLOCK_PREFIX = /^(#{1,6} |> ?)/;
const LIST_PREFIX = /^(\s*)([-*+] \[[ xX]\] (?:<!-- todo:[\w-]+ --> ?)?|[-*+] |\d+[.)] )/;
const FENCE = /^\s*(```|~~~)/;

/** The lines the selection touches. */
function selectedLines(state: EditorState): Line[] {
  const { from, to } = state.selection.main;
  const out: Line[] = [];
  for (let n = state.doc.lineAt(from).number; n <= state.doc.lineAt(to).number; n++) out.push(state.doc.line(n));
  return out;
}

const inFence = (state: EditorState, lineNo: number) => {
  let open = false;
  for (let n = 1; n < lineNo; n++) if (FENCE.test(state.doc.line(n).text)) open = !open;
  return open || FENCE.test(state.doc.line(lineNo).text);
};

/** The style of the line the cursor is on. */
export function styleAt(state: EditorState): BlockStyle {
  const line = state.doc.lineAt(state.selection.main.head);
  if (inFence(state, line.number)) return 'code';
  const h = /^(#{1,6}) /.exec(line.text);
  if (h) return h[1].length === 1 ? 'title' : h[1].length === 2 ? 'heading' : 'subheading';
  return /^>/.test(line.text) ? 'quote' : 'body';
}

export function listAt(state: EditorState): ListKind | null {
  return listKind(state.doc.lineAt(state.selection.main.head).text);
}
function listKind(text: string): ListKind | null {
  const m = LIST_PREFIX.exec(text);
  if (!m) return null;
  return /\[[ xX]\]/.test(m[2]) ? 'task' : /\d/.test(m[2]) ? 'number' : 'bullet';
}

export function setStyle(view: EditorView, style: BlockStyle) {
  const { state } = view;
  const lines = selectedLines(state);
  if (style === 'code') {
    if (inFence(state, lines[0].number)) return;
    const first = lines[0];
    const last = lines[lines.length - 1];
    view.dispatch({
      changes: [
        { from: first.from, insert: '```\n' },
        { from: last.to, insert: '\n```' },
      ],
      selection: { anchor: first.from + 4, head: last.to + 4 },
    });
    return view.focus();
  }
  const prefix = BLOCK_STYLES.find((s) => s.id === style)!.prefix;
  view.dispatch({
    changes: lines.map((l) => {
      const m = BLOCK_PREFIX.exec(l.text);
      return { from: l.from, to: l.from + (m ? m[0].length : 0), insert: prefix };
    }),
  });
  view.focus();
}

/** Makes the lines a list of that kind, or plain lines again if they already are one. */
export function toggleList(view: EditorView, kind: ListKind) {
  const lines = selectedLines(view.state);
  const off = lines.every((l) => listKind(l.text) === kind);
  view.dispatch({
    changes: lines.map((l, i) => {
      const m = LIST_PREFIX.exec(l.text);
      const indent = m ? m[1] : (/^\s*/.exec(l.text)?.[0] ?? '');
      const prefix = off ? '' : kind === 'bullet' ? '- ' : kind === 'task' ? '- [ ] ' : `${i + 1}. `;
      return { from: l.from + indent.length, to: l.from + (m ? m[0].length : indent.length), insert: prefix };
    }),
  });
  view.focus();
}

/** Is the selection (or the word the cursor is in) wrapped in this mark? */
export function hasMark(state: EditorState, mark: Mark) {
  const [open, close] = MARKS[mark];
  const { from, to } = state.selection.main;
  const line = state.doc.lineAt(from);
  if (state.doc.lineAt(to).number !== line.number) return false;
  const before = line.text.slice(0, from - line.from);
  const after = line.text.slice(to - line.from);
  const a = before.lastIndexOf(open);
  const b = after.indexOf(close);
  if (a < 0 || b < 0) return false;
  // Bold's ** isn't italic, and the mark mustn't close before the selection starts.
  if (mark === 'italic' && (before[a - 1] === '_' || after[b + 1] === '_')) return false;
  return !before.slice(a + open.length).includes(close) && !after.slice(0, b).includes(open);
}

/** Wraps the selection in a mark, or unwraps it if it's already marked. With nothing selected, starts one. */
export function toggleMark(view: EditorView, mark: Mark) {
  const [open, close] = MARKS[mark];
  const { state } = view;
  const { from, to } = state.selection.main;
  const sel = state.sliceDoc(from, to);
  if (sel.length > open.length + close.length && sel.startsWith(open) && sel.endsWith(close)) {
    view.dispatch({ changes: { from, to, insert: sel.slice(open.length, sel.length - close.length) }, selection: { anchor: from, head: to - open.length - close.length } });
  } else if (state.sliceDoc(from - open.length, from) === open && state.sliceDoc(to, to + close.length) === close) {
    view.dispatch({
      changes: [
        { from: from - open.length, to: from },
        { from: to, to: to + close.length },
      ],
      selection: { anchor: from - open.length, head: to - open.length },
    });
  } else {
    view.dispatch({ changes: { from, to, insert: open + sel + close }, selection: { anchor: from + open.length, head: to + open.length } });
  }
  view.focus();
}

/** [selected text](…) with the cursor where the address goes. */
export function insertLink(view: EditorView) {
  const { from, to } = view.state.selection.main;
  const text = view.state.sliceDoc(from, to) || 'link';
  const insert = `[${text}]()`;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length - 1 } });
  view.focus();
}

/** Types "@" or "#" at the cursor and opens the suggestions. */
export function typeTrigger(view: EditorView, ch: '@' | '#') {
  const { from, to } = view.state.selection.main;
  const prev = view.state.sliceDoc(from - 1, from);
  const insert = (prev && !/\s/.test(prev) ? ' ' : '') + ch;
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.type' });
  view.focus();
  startCompletion(view);
}

export const undo = (view: EditorView) => (undoCmd(view), view.focus());
export const redo = (view: EditorView) => (redoCmd(view), view.focus());

/** What the bars show as on: the line's style, its list, and the marks around the selection. */
export function formatState(state: EditorState) {
  return {
    style: styleAt(state),
    list: listAt(state),
    marks: Object.fromEntries((Object.keys(MARKS) as Mark[]).map((m) => [m, hasMark(state, m)])) as Record<Mark, boolean>,
  };
}
export type FormatState = ReturnType<typeof formatState>;
