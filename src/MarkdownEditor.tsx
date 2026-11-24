/**
 * A note's text as live markdown: what you type is plain markdown (so the file stays
 * readable in Obsidian or any editor), and every line except the one you're on shows
 * formatted — "## " becomes a heading, "- " a bullet, "- [ ] " a checkbox, **bold**,
 * *italic*, `code`, ~~struck~~, [links](…), > quotes, --- rules, #tags (a chip, as everywhere in Jot),
 * @people (a name pill) and pictures: a line that is just `![](attachments/…)` shows the image.
 * Paste or drop an image to add it; it's saved in the Jot folder's attachments/.
 * Typing @ suggests people; a new name can be added to People from there.
 * Return carries a list on; Return on an empty item ends it.
 */
import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { Compartment, EditorState, Facet, Prec, StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IMAGE_LINE, imageFiles, NoteImage, saveImages } from './NoteImage';
import { initials, MENTION_RE, personFor, tagColor, type Person } from './store';

/** Everyone in People, for mention pills and @ suggestions. */
const NOBODY: Person[] = [];
const peopleFacet = Facet.define<Person[], Person[]>({ combine: (v) => v[0] ?? [] });

class MentionWidget extends WidgetType {
  constructor(
    readonly handle: string,
    readonly name: string | null,
  ) {
    super();
  }
  eq(o: MentionWidget) {
    return o.handle === this.handle && o.name === this.name;
  }
  toDOM() {
    const color = this.name ? tagColor(this.handle) : '#8e8e93';
    const pill = document.createElement('span');
    pill.className = this.name ? 'mention' : 'mention unknown';
    pill.style.color = color;
    pill.style.background = `${color}1a`;
    pill.title = this.name ? `${this.name} (@${this.handle})` : `@${this.handle} isn't in People yet`;
    const dot = document.createElement('i');
    dot.style.background = color;
    dot.textContent = initials(this.name ?? this.handle);
    pill.append(dot, this.name ? this.name.split(/\s+/)[0] : `@${this.handle}`);
    return pill;
  }
}

const HEADING = /^(#{1,6}) /;
const TASK = /^(\s*)([-*+]) \[([ xX])\] /;
const BULLET = /^(\s*)([-*+]) (?!\[[ xX]\] )/;
const NUMBERED = /^(\s*)(\d+)[.)] /;
const QUOTE = /^(\s*)> ?/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*(```|~~~)/;

const hide = Decoration.replace({});

class Bullet extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'md-bullet';
    s.setAttribute('aria-hidden', 'true');
    return s;
  }
}

class Check extends WidgetType {
  constructor(
    readonly done: boolean,
    readonly at: number,
  ) {
    super();
  }
  eq(o: Check) {
    return o.done === this.done && o.at === this.at;
  }
  toDOM(view: EditorView) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = this.done ? 'md-check on' : 'md-check';
    b.setAttribute('aria-label', this.done ? 'Mark as not done' : 'Mark as done');
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      // Flip the character inside [ ] — the text stays markdown.
      view.dispatch({ changes: { from: this.at, to: this.at + 1, insert: this.done ? ' ' : 'x' } });
    });
    return b;
  }
  ignoreEvent() {
    return true;
  }
}

class Rule extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const hr = document.createElement('span');
    hr.className = 'md-rule';
    return hr;
  }
}

/** Inline marks: **bold**, *italic* / _italic_, `code`, ~~strike~~, [text](url), bare URLs, #tags. */
function inline(text: string, from: number, editing: boolean, out: Range<Decoration>[], people: Person[]) {
  const mark = (cls: string, a: number, b: number) => out.push(Decoration.mark({ class: cls }).range(from + a, from + b));
  const conceal = (a: number, b: number) => !editing && b > a && out.push(hide.range(from + a, from + b));
  const code: [number, number][] = [];
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    const i = m.index!;
    code.push([i, i + m[0].length]);
    mark('md-code', i + 1, i + m[0].length - 1);
    conceal(i, i + 1);
    conceal(i + m[0].length - 1, i + m[0].length);
  }
  const inCode = (i: number) => code.some(([a, b]) => i >= a && i < b);
  for (const m of text.matchAll(/\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g)) {
    const i = m.index!;
    if (inCode(i)) continue;
    mark('md-strong', i + 2, i + m[0].length - 2);
    conceal(i, i + 2);
    conceal(i + m[0].length - 2, i + m[0].length);
  }
  for (const m of text.matchAll(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])|(^|[^_\w])_([^_\s][^_\n]*?)_(?![_\w])/g)) {
    const i = m.index! + (m[1] ?? m[3] ?? '').length;
    const inner = m[2] ?? m[4];
    if (inCode(i)) continue;
    mark('md-em', i + 1, i + 1 + inner.length);
    conceal(i, i + 1);
    conceal(i + 1 + inner.length, i + 2 + inner.length);
  }
  for (const m of text.matchAll(/~~([^~\n]+?)~~/g)) {
    const i = m.index!;
    if (inCode(i)) continue;
    mark('md-strike', i + 2, i + m[0].length - 2);
    conceal(i, i + 2);
    conceal(i + m[0].length - 2, i + m[0].length);
  }
  for (const m of text.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    const i = m.index!;
    if (inCode(i)) continue;
    mark('md-link', i + 1, i + 1 + m[1].length);
    conceal(i, i + 1);
    conceal(i + 1 + m[1].length, i + m[0].length);
  }
  for (const m of text.matchAll(/(^|\s)(https?:\/\/[^\s)]+)/g)) {
    const i = m.index! + m[1].length;
    if (!inCode(i)) mark('md-link', i, i + m[2].length);
  }
  // @people: a name pill off the line you're on; the raw @handle while you edit it.
  for (const m of text.matchAll(MENTION_RE)) {
    const i = m.index! + m[1].length;
    if (inCode(i)) continue;
    const end = i + 1 + m[2].length;
    if (editing) mark('md-mention-raw', i, end);
    else out.push(Decoration.replace({ widget: new MentionWidget(m[2], personFor(people, m[2])?.name ?? null) }).range(from + i, from + end));
  }
  // A tag needs a letter, as everywhere else in Jot ("PR #21" isn't one).
  for (const m of text.matchAll(/(^|\s)(#(?=[\p{L}\d/_-]*\p{L})[\p{L}\d][\p{L}\d/_-]*)/gu)) {
    const i = m.index! + m[1].length;
    if (inCode(i)) continue;
    // The same chip as the note's title row and the to-do list (.tag in styles.css).
    const style = `--tag: ${tagColor(m[2].slice(1).toLowerCase())}`;
    out.push(Decoration.mark({ class: 'tag inline', attributes: { style } }).range(from + i, from + i + m[2].length));
  }
}

function decorate(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [];
  const { state } = view;
  const active = new Set<number>();
  if (view.hasFocus)
    for (const r of state.selection.ranges) for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) active.add(n);
  // Code fences can start above what's visible, so scan from the top.
  let fenced = false;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const text = line.text;
    const editing = active.has(n);
    const lineClass = (cls: string) => out.push(Decoration.line({ class: cls }).range(line.from));
    if (FENCE.test(text)) {
      fenced = !fenced;
      lineClass('md-fence');
      continue;
    }
    if (fenced) {
      lineClass('md-codeblock');
      continue;
    }
    if (IMAGE_LINE.test(text)) continue; // drawn as the picture (see `pictures` below)
    if (RULE.test(text) && !editing) {
      out.push(Decoration.replace({ widget: new Rule() }).range(line.from, line.to));
      continue;
    }
    let start = 0;
    const h = HEADING.exec(text);
    if (h) {
      lineClass(`md-h md-h${h[1].length}`);
      if (!editing) out.push(hide.range(line.from, line.from + h[0].length));
      start = h[0].length;
    } else {
      const q = QUOTE.exec(text);
      if (q) {
        lineClass('md-quote');
        if (!editing) out.push(hide.range(line.from + q[1].length, line.from + q[0].length));
      }
      const t = TASK.exec(text);
      const b = !t && BULLET.exec(text);
      const num = !t && !b && NUMBERED.exec(text);
      if (t) {
        const done = t[3] !== ' ';
        lineClass(done ? 'md-task md-done' : 'md-task');
        if (!editing) out.push(Decoration.replace({ widget: new Check(done, line.from + t[1].length + 3) }).range(line.from + t[1].length, line.from + t[0].length));
        start = t[0].length;
      } else if (b) {
        lineClass('md-li');
        if (!editing) out.push(Decoration.replace({ widget: new Bullet() }).range(line.from + b[1].length, line.from + b[0].length));
        start = b[0].length;
      } else if (num) {
        lineClass('md-li md-ol');
        out.push(Decoration.mark({ class: 'md-num' }).range(line.from + num[1].length, line.from + num[0].length - 1));
        start = num[0].length;
      }
    }
    inline(text.slice(start), line.from + start, editing, out, state.facet(peopleFacet));
  }
  return Decoration.set(out, true);
}

/** A picture in the text, drawn by NoteImage (click to enlarge, × to take it out of the note). */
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

const setFocus = StateEffect.define<boolean>();
const decodeSrc = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

/**
 * Image lines show as the picture. On the line you're on, the markdown shows too (above the picture),
 * so it can be edited or deleted like any text. Block widgets have to come from a state field.
 */
function pictureDecos(state: EditorState, focused: boolean): DecorationSet {
  const active = new Set<number>();
  if (focused) for (const r of state.selection.ranges) for (let n = state.doc.lineAt(r.from).number; n <= state.doc.lineAt(r.to).number; n++) active.add(n);
  const out: Range<Decoration>[] = [];
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const m = IMAGE_LINE.exec(line.text);
    if (!m) continue;
    const widget = new ImageWidget(decodeSrc(m[2]), m[1]);
    out.push(active.has(n) ? Decoration.widget({ widget, block: true, side: 1 }).range(line.to) : Decoration.replace({ widget, block: true }).range(line.from, line.to));
  }
  return Decoration.set(out);
}

const pictures = StateField.define<{ focused: boolean; decos: DecorationSet }>({
  create: (state) => ({ focused: false, decos: pictureDecos(state, false) }),
  update(v, tr) {
    let focused = v.focused;
    for (const e of tr.effects) if (e.is(setFocus)) focused = e.value;
    if (!tr.docChanged && !tr.selection && focused === v.focused) return v;
    return { focused, decos: pictureDecos(tr.state, focused) };
  },
  provide: (f) => EditorView.decorations.from(f, (v) => v.decos),
});

/** Saves pasted or dropped images and puts each on its own line at `at`. */
async function insertImages(view: EditorView, files: File[], at: number, prefix: string) {
  const lines = await saveImages(files, prefix);
  if (!lines.length) return;
  const doc = view.state.doc;
  const pos = Math.min(at, doc.length);
  const line = doc.lineAt(pos);
  // Own lines, and a line after the last picture to carry on writing in.
  const insert = (pos > line.from ? '\n' : '') + lines.join('\n') + (pos < line.to || pos === doc.length ? '\n' : '');
  view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length } });
  view.focus();
}

function imageInput(prefix: { current: string }) {
  return [
    EditorView.focusChangeEffect.of((_state, focusing) => setFocus.of(focusing)),
    pictures,
    EditorView.domEventHandlers({
      paste(e, view) {
        const files = imageFiles(e.clipboardData?.items);
        if (!files.length) return false;
        e.preventDefault();
        insertImages(view, files, view.state.selection.main.head, prefix.current);
        return true;
      },
      dragover(e) {
        if (!imageFiles(e.dataTransfer?.items).length) return false;
        e.preventDefault();
        return true;
      },
      drop(e, view) {
        const files = imageFiles(e.dataTransfer?.files);
        if (!files.length) return false;
        e.preventDefault();
        const at = view.posAtCoords({ x: e.clientX, y: e.clientY }) ?? view.state.doc.length;
        insertImages(view, files, view.state.doc.lineAt(at).to, prefix.current);
        return true;
      },
    }),
  ];
}

const livePreview = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = decorate(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged) this.decorations = decorate(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** Typing "@ma" suggests people; the last option adds what's typed to People. */
function mentionSource(addPerson: { current?: (name: string) => string | null }) {
  return (ctx: CompletionContext) => {
    const word = ctx.matchBefore(/(?:^|[\s(])@[\p{L}\d._ -]*$/u);
    if (!word) return null;
    const at = word.text.indexOf('@');
    const typed = word.text.slice(at + 1);
    if (typed.includes('  ') || typed.length > 30) return null;
    const q = typed.trim().toLowerCase();
    const people = ctx.state.facet(peopleFacet);
    const matches = people.filter((p) => !q || p.handle.startsWith(q) || p.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(q)) || p.name.toLowerCase().includes(q));
    const options: Completion[] = matches.slice(0, 8).map((p) => ({ label: p.name, detail: `@${p.handle}`, apply: `@${p.handle} ` }));
    if (q && addPerson.current && !people.some((p) => p.name.toLowerCase() === q)) {
      const name = typed.trim();
      options.push({
        label: `Add “${name}” to People`,
        apply: (view, _c, from, to) => {
          const handle = addPerson.current?.(name);
          if (handle) view.dispatch({ changes: { from, to, insert: `@${handle} ` }, selection: { anchor: from + handle.length + 2 } });
        },
      });
    }
    return options.length ? { from: word.from + at, options, filter: false } : null;
  };
}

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

export type MarkdownEditorHandle = { focus(): void };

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
  }
>(function MarkdownEditor({ value, onChange, placeholder, className, label, people = NOBODY, onAddPerson, imagePrefix = '' }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const adder = useRef(onAddPerson);
  adder.current = onAddPerson;
  const peopleSlot = useRef(new Compartment());
  const prefix = useRef(imagePrefix);
  prefix.current = imagePrefix;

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
          placeholderExt(placeholder ?? ''),
          peopleSlot.current.of(peopleFacet.of(people)),
          autocompletion({ override: [mentionSource(adder)], icons: false }),
          livePreview,
          imageInput(prefix),
          EditorView.contentAttributes.of({ 'aria-label': label ?? 'Note', spellcheck: 'true', autocorrect: 'on' }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) changed.current(u.state.doc.toString());
          }),
        ],
      }),
    });
    view.current = v;
    return () => v.destroy();
    // The editor owns its text once made; outside changes come in below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The text changed from outside (another app, an import, undo): show it.
  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc.toString();
    if (doc === value) return;
    v.dispatch({ changes: { from: 0, to: doc.length, insert: value }, selection: { anchor: Math.min(v.state.selection.main.head, value.length) } });
  }, [value]);

  // People added or renamed: the pills and suggestions follow.
  useEffect(() => {
    view.current?.dispatch({ effects: peopleSlot.current.reconfigure(peopleFacet.of(people)) });
  }, [people]);

  useImperativeHandle(ref, () => ({ focus: () => view.current?.focus() }));

  return (
    <div
      className={`md-editor ${className ?? ''}`}
      ref={host}
      onMouseDown={(e) => {
        // Space below or beside the text still puts the cursor in the note.
        const v = view.current;
        if (!v || v.contentDOM.contains(e.target as Node)) return;
        e.preventDefault();
        v.focus();
        v.dispatch({ selection: { anchor: v.posAtCoords({ x: e.clientX, y: e.clientY }, false) } });
      }}
    />
  );
});
