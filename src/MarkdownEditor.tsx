/**
 * A note's text as live markdown: what you type is plain markdown (so the file stays
 * readable in Obsidian or any editor), and every line except the one you're on shows
 * formatted — "## " becomes a heading, "- " a bullet, "- [ ] " a checkbox, **bold**,
 * *italic*, `code`, ~~struck~~, [links](…) and bare addresses (short, or a chip: see linkView), > quotes, --- rules, #tags (a chip, as everywhere in Jot),
 * @people (a name pill) and pictures: a line that is just `![](attachments/…)` shows the image.
 * Paste or drop an image to add it (a drop lands at the cursor; see ImageDrop); it's saved in the Jot folder's attachments/.
 * Typing @ suggests people; a new name can be added to People from there.
 * Return carries a list on; Return on an empty item ends it.
 *
 * How lines are drawn is in liveMarkdown; pictures and dropping in editorPictures; @ and / suggestions in editorMenus.
 */
import { autocompletion } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { setTyping } from './actions';
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { blockHandles, moveBlockKeys } from './blockDrag';
import { linkHandling } from './linkView';
import { SelectionBar } from './FormatBar';
import { insertLink, setStyle, toggleList, toggleMark } from './formatting';
import { IMAGE_LINE } from './NoteImage';
import type { Person } from './store';
import { actionBeingWritten, FENCE, HEADING, linkedFacet, livePreview, NOBODY, peopleFacet, prefixRange, QUOTE, RULE, TABLE_ROW, type LinkedTodos } from './liveMarkdown';
import { imageInput } from './editorPictures';
import { fileDirFacet } from './fileView';
import { mentionSource, slashIcon, slashSource } from './editorMenus';
export type { LinkedTodo, LinkedTodos } from './liveMarkdown';
export { dropPosition, insertImages, showDropMark } from './editorPictures';

/** Hidden markdown is for making formatting, not for editing around: these keep the cursor and keys out of it. */
const BLOCK_WIDGET_LINE = (text: string) => IMAGE_LINE.test(text) || RULE.test(text);

/**
 * The cursor never rests inside or just before a line's hidden "## " / "- " (typing there would break it),
 * and right after it, it belongs to the text that follows (so it's drawn beside "Plan", not on the hidden "## ").
 */
const skipPrefix = EditorState.transactionFilter.of((tr) => {
  if ((!tr.selection && !tr.docChanged) || tr.isUserEvent('delete')) return tr;
  const sel = tr.newSelection.main;
  if (!sel.empty) return tr;
  const r = prefixRange(tr.newDoc.lineAt(sel.head));
  if (!r || sel.head < r[0] || sel.head > r[1] || (sel.head === r[1] && sel.assoc > 0)) return tr;
  return [tr, { selection: EditorSelection.create([EditorSelection.cursor(r[1], 1)]), sequential: true }];
});

/**
 * Does the text end in something you can't type after on the same line (a table, a picture, a divider,
 * a code block)? Then there's a strip below it to click, and ↓ from it, to start a new line.
 */
function endsInBlock(state: EditorState) {
  const last = state.doc.line(state.doc.lines).text;
  return TABLE_ROW.test(last) || IMAGE_LINE.test(last) || RULE.test(last) || FENCE.test(last);
}
/** Is this point below the end of the text, when it ends in a table or picture? */
const belowEndBlock = (view: EditorView, y: number) => endsInBlock(view.state) && y > view.documentTop + view.lineBlockAt(view.state.doc.length).bottom;
const blockEnd = [
  EditorView.editorAttributes.compute(['doc'], (state) => (endsInBlock(state) ? { class: 'md-ends-block' } : ({} as Record<string, string>))),
  EditorView.domEventHandlers({
    mousedown(e, view) {
      if (e.button !== 0 || !belowEndBlock(view, e.clientY)) return false;
      e.preventDefault();
      writeAfterEnd(view);
      return true;
    },
  }),
];
/** Starts a new, empty line at the end of the text and puts the cursor on it. */
function writeAfterEnd(view: EditorView) {
  const end = view.state.doc.length;
  view.dispatch({ changes: { from: end, insert: '\n' }, selection: { anchor: end + 1 }, scrollIntoView: true, userEvent: 'input' });
  view.focus();
}

const editKeys = Prec.highest(
  keymap.of([
    {
      key: 'ArrowDown',
      run(view) {
        const sel = view.state.selection.main;
        if (!sel.empty || view.state.doc.lineAt(sel.head).number !== view.state.doc.lines || !endsInBlock(view.state)) return false;
        writeAfterEnd(view);
        return true;
      },
    },
    {
      key: 'Backspace',
      run(view) {
        const sel = view.state.selection.main;
        if (!sel.empty) return false;
        const p = sel.head;
        const { doc } = view.state;
        const line = doc.lineAt(p);
        // At the start of a heading, bullet, to-do or quote: it becomes a plain line.
        const r = prefixRange(line);
        if (r && p === r[1]) {
          view.dispatch({ changes: { from: r[0], to: r[1] }, userEvent: 'delete.backward' });
          return true;
        }
        // Just after hidden ** (or _, ~~, ==, <u>): delete the letter beside it, not the marker.
        const pair = view.plugin(livePreview)?.drawn.pairs.find((x) => x.close[1] === p || x.open[1] === p);
        if (pair) {
          const closing = pair.close[1] === p;
          const marker = closing ? pair.close : pair.open;
          // The last letter of a mark takes the mark with it.
          if (closing && pair.close[0] - pair.open[1] <= 1) view.dispatch({ changes: { from: pair.open[0], to: pair.close[1] }, userEvent: 'delete.backward' });
          else if (marker[0] > 0) view.dispatch({ changes: { from: marker[0] - 1, to: marker[0] }, userEvent: 'delete.backward' });
          return true;
        }
        // At the start of a line under a picture or a rule: that goes (Undo brings it back).
        if (p === line.from && line.number > 1 && line.text.trim()) {
          const prev = doc.line(line.number - 1);
          if (BLOCK_WIDGET_LINE(prev.text)) {
            view.dispatch({ changes: { from: prev.from, to: prev.to + 1 }, userEvent: 'delete.backward' });
            return true;
          }
        }
        return false;
      },
    },
    {
      // Return at the very start of a heading or list item opens a line above, rather than splitting off the "## ".
      key: 'Enter',
      run(view) {
        const sel = view.state.selection.main;
        if (!sel.empty) return false;
        const line = view.state.doc.lineAt(sel.head);
        const r = prefixRange(line);
        if (!r || sel.head !== r[1] || r[1] === line.to) return false;
        const lead = line.text.slice(0, r[1] - line.from);
        const above = HEADING.test(line.text) || QUOTE.test(line.text) ? '' : lead.replace(/\[[xX]\]/, '[ ]').replace(/<!-- todo:[\w-]+ --> ?/, '');
        view.dispatch({ changes: { from: line.from, insert: `${above}\n` }, selection: { anchor: sel.head + above.length + 1 }, userEvent: 'input' });
        return true;
      },
    },
  ]),
);

/** Typing "@ma" suggests people; the last option adds what's typed to People. */
const boxShorthand = EditorView.inputHandler.of((view, from, to, text) => {
  if (text !== ' ' || from !== to) return false;
  const line = view.state.doc.lineAt(from);
  const m = /^(\s*)\[\]$/.exec(line.text.slice(0, from - line.from));
  if (!m) return false;
  view.dispatch({ changes: { from: line.from + m[1].length, to: from, insert: '- [ ] ' }, selection: { anchor: line.from + m[1].length + 6 } });
  return true;
});

/** Return on an empty "- ", "- [ ] " or "1. " ends the list instead of carrying it on. */
const endEmptyItem = Prec.highest(
  keymap.of([
    {
      key: 'Enter',
      run(view) {
        const sel = view.state.selection.main;
        if (!sel.empty) return false;
        const line = view.state.doc.lineAt(sel.head);
        if (sel.head !== line.to || !/^\s*([-*+] (\[[ xX]\] )?|\d+[.)] )$/.test(line.text)) return false;
        view.dispatch({ changes: { from: line.from, to: line.to, insert: '' } });
        return true;
      },
    },
  ]),
);

/** Formatting shortcuts (the same as the bars' buttons). */
const formatKeys = keymap.of([
  { key: 'Mod-b', run: (v) => (toggleMark(v, 'bold'), true) },
  { key: 'Mod-i', run: (v) => (toggleMark(v, 'italic'), true) },
  { key: 'Mod-u', run: (v) => (toggleMark(v, 'underline'), true) },
  { key: 'Mod-Shift-x', run: (v) => (toggleMark(v, 'strike'), true) },
  { key: 'Mod-Shift-h', run: (v) => (toggleMark(v, 'highlight'), true) },
  // ⌘K links selected text; with nothing selected it opens the palette (App) instead.
  { key: 'Mod-k', run: (v) => !v.state.selection.main.empty && (insertLink(v), true) },
  { key: 'Mod-Alt-1', run: (v) => (setStyle(v, 'title'), true) },
  { key: 'Mod-Alt-2', run: (v) => (setStyle(v, 'heading'), true) },
  { key: 'Mod-Alt-3', run: (v) => (setStyle(v, 'subheading'), true) },
  { key: 'Mod-Alt-0', run: (v) => (setStyle(v, 'body'), true) },
  { key: 'Mod-Shift-8', run: (v) => (toggleList(v, 'bullet'), true) },
  { key: 'Mod-Shift-7', run: (v) => (toggleList(v, 'number'), true) },
  { key: 'Mod-Shift-9', run: (v) => (toggleList(v, 'task'), true) },
]);

// The editor you were last in (a dropped picture goes there); and each editor's picture-name prefix.
let last: EditorView | null = null;
const prefixes = new WeakMap<EditorView, { current: string }>();
const visited = new WeakSet<EditorView>();
export const lastEditor = () => (last && last.dom.isConnected ? last : null);
/** Has this editor ever had the cursor in it? (Else a dropped picture goes at the end.) */
export const beenIn = (v: EditorView) => visited.has(v);
export const imagePrefixOf = (v: EditorView) => prefixes.get(v)?.current ?? '';

/** focus(at): put the cursor at that place in the text (else wherever it was). */
/** The hint on an empty line, drawn after the cursor like a placeholder; not part of the text. */
class HintWidget extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(o: HintWidget) {
    return o.text === this.text;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'md-line-hint';
    s.setAttribute('aria-hidden', 'true');
    s.textContent = this.text;
    return s;
  }
  ignoreEvent() {
    return false;
  }
}
/** Shows `text` on the empty line the cursor is on, while the editor has focus and the note isn't empty. */
const emptyLineHint = (text: string) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      constructor(v: EditorView) {
        this.decorations = this.build(v);
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.selectionSet || u.focusChanged) this.decorations = this.build(u.view);
      }
      build(v: EditorView): DecorationSet {
        const sel = v.state.selection.main;
        if (!v.hasFocus || !sel.empty || v.state.doc.length === 0) return Decoration.none;
        const line = v.state.doc.lineAt(sel.head);
        if (line.text.trim() !== '') return Decoration.none;
        return Decoration.set([Decoration.widget({ widget: new HintWidget(text), side: 1 }).range(line.to)]);
      }
    },
    { decorations: (p) => p.decorations },
  );

export type MarkdownEditorHandle = { focus(at?: number): void; view(): EditorView | null };

export const MarkdownEditor = forwardRef<
  MarkdownEditorHandle,
  {
    value: string;
    onChange: (value: string) => void;
    placeholder?: string;
    className?: string;
    label?: string;
    /** Everyone in People: @mentions show as their name, and @ suggests them. */
    people?: Person[];
    /** Adds a new name to People from the @ suggestions; returns their handle. */
    onAddPerson?: (name: string) => string | null;
    /** Starts the file name of pasted or dropped images (the note's title, say). */
    imagePrefix?: string;
    /** The note's own folder in the Jot folder ("pages/Property"), for file links written relative to its file. */
    fileDir?: string;
    /** A meeting's to-dos: its checklist lines that are to-dos show as them. */
    todos?: LinkedTodos;
    /** A quiet hint on the empty line the cursor is on, once there's text ("Type / for…"). */
    lineHint?: string;
  }
>(function MarkdownEditor({ value, onChange, placeholder, className, label, people = NOBODY, onAddPerson, imagePrefix = '', todos, lineHint, fileDir = 'pages' }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const adder = useRef(onAddPerson);
  adder.current = onAddPerson;
  const peopleSlot = useRef(new Compartment());
  const todosSlot = useRef(new Compartment());
  const dirSlot = useRef(new Compartment());
  /** The unlinked action line the cursor is in, if any. */
  const writing = useRef<{ line: number; text: string } | null>(null);
  const prefix = useRef(imagePrefix);
  prefix.current = imagePrefix;
  /** Where the bar over selected text goes (null: no selection, or still dragging it out). */
  const [bubble, setBubble] = useState<{ left: number; top: number } | null>(null);
  const pressing = useRef(false);
  const placeBubble = useRef(() => {});
  placeBubble.current = () => {
    const v = view.current;
    const sel = v?.state.selection.main;
    if (!v || !sel || sel.empty || !v.hasFocus || pressing.current) return setBubble(null);
    const a = v.coordsAtPos(sel.from);
    const b = v.coordsAtPos(sel.to);
    if (!a || !b) return setBubble(null);
    const top = Math.min(a.top, b.top) - 46;
    const left = Math.max(8, Math.min(a.left, window.innerWidth - 520));
    setBubble({ left, top: top < 8 ? Math.max(a.bottom, b.bottom) + 8 : top });
  };

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          history(),
          endEmptyItem,
          markdown(), // its keymap carries lists on with Return
          keymap.of([...markdownKeymap, ...defaultKeymap, ...historyKeymap]),
          EditorView.lineWrapping,
          // Jot draws its own cursor: Safari's (the Mac app's engine) vanishes beside hidden markdown like a heading's "## ".
          drawSelection(),
          placeholderExt(placeholder ?? ''),
          lineHint ? emptyLineHint(lineHint) : [],
          peopleSlot.current.of(peopleFacet.of(people)),
          todosSlot.current.of(linkedFacet.of(todos ?? null)),
          dirSlot.current.of(fileDirFacet.of(fileDir)),
          autocompletion({ override: [mentionSource(adder), slashSource], icons: false, addToOptions: [slashIcon] }),
          livePreview,
          imageInput(prefix),
          blockEnd,
          EditorView.contentAttributes.of({ 'aria-label': label ?? 'Note', spellcheck: 'true', autocorrect: 'on' }),
          editKeys,
          boxShorthand,
          skipPrefix,
          formatKeys,
          moveBlockKeys,
          blockHandles,
          linkHandling,
          EditorView.updateListener.of((u) => {
            // A meeting's action being written: its to-do waits until you leave the line (set before the change goes out).
            const linked = u.state.facet(linkedFacet);
            if (linked) {
              const was = writing.current;
              writing.current = actionBeingWritten(u.state, u.view.hasFocus);
              setTyping(writing.current?.text ?? null);
              if (was && was.line !== writing.current?.line && !u.docChanged) linked.relink();
            }
            if (u.docChanged) changed.current(u.state.doc.toString());
            if (u.focusChanged && u.view.hasFocus) {
              last = u.view;
              visited.add(u.view);
            }
            if (u.focusChanged || ((u.docChanged || u.selectionSet) && u.view.hasFocus)) placeBubble.current();
          }),
        ],
      }),
    });
    view.current = v;
    prefixes.set(v, prefix);
    // The bar over a selection waits until you let go of the mouse, and follows the text when it scrolls.
    const down = () => {
      pressing.current = true;
      setBubble(null);
    };
    const up = () => {
      if (!pressing.current) return;
      pressing.current = false;
      placeBubble.current();
    };
    const scrolled = () => placeBubble.current();
    v.contentDOM.addEventListener('mousedown', down);
    window.addEventListener('mouseup', up);
    window.addEventListener('scroll', scrolled, true);
    return () => {
      v.contentDOM.removeEventListener('mousedown', down);
      window.removeEventListener('mouseup', up);
      window.removeEventListener('scroll', scrolled, true);
      if (last === v) last = null;
      // Going elsewhere (To-Dos, another meeting) while still on an action's line counts as leaving the line:
      // its to-do is made now, so it's waiting in To-Dos when you get there.
      if (writing.current) {
        writing.current = null;
        setTyping(null);
        v.state.facet(linkedFacet)?.relink();
      }
      v.destroy();
    };
    // The editor owns its text once made; outside changes come in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The text changed from outside (another app, an import, undo): show it.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc.toString();
    if (doc === value) return;
    // Only the part that changed (say, a to-do's id added to the line above), so the cursor stays where it was.
    let start = 0;
    while (start < doc.length && start < value.length && doc[start] === value[start]) start++;
    let end = 0;
    while (end < doc.length - start && end < value.length - start && doc[doc.length - 1 - end] === value[value.length - 1 - end]) end++;
    v.dispatch({ changes: { from: start, to: doc.length - end, insert: value.slice(start, value.length - end) } });
  }, [value]);

  // People added or renamed: the pills and suggestions follow.
  useEffect(() => {
    view.current?.dispatch({ effects: peopleSlot.current.reconfigure(peopleFacet.of(people)) });
  }, [people]);
  useEffect(() => {
    view.current?.dispatch({ effects: todosSlot.current.reconfigure(linkedFacet.of(todos ?? null)) });
  }, [todos]);
  useEffect(() => {
    view.current?.dispatch({ effects: dirSlot.current.reconfigure(fileDirFacet.of(fileDir)) });
  }, [fileDir]);

  useImperativeHandle(ref, () => ({
    focus: (at?: number) => {
      const v = view.current;
      if (!v) return;
      if (at !== undefined && at >= 0 && at <= v.state.doc.length) v.dispatch({ selection: { anchor: at }, scrollIntoView: true });
      v.focus();
    },
    view: () => view.current,
  }));

  return (
    <>
    <div
      className={`md-editor ${className ?? ''}`}
      ref={host}
      onMouseDown={(e) => {
        // Space below or beside the text still puts the cursor in the note.
        const v = view.current;
        if (!v || v.contentDOM.contains(e.target as Node) || (e.target as Element).closest('.blk-handle')) return;
        e.preventDefault();
        // Below a table or picture at the end: start a new line there.
        if (belowEndBlock(v, e.clientY)) return writeAfterEnd(v);
        v.focus();
        v.dispatch({ selection: { anchor: v.posAtCoords({ x: e.clientX, y: e.clientY }, false) } });
      }}
    />
    {bubble && view.current && <SelectionBar view={view.current} at={bubble} />}
    </>
  );
});
