/**
 * A note's text as live markdown: what you type is plain markdown (so the file stays
 * readable in Obsidian or any editor), and every line except the one you're on shows
 * formatted — "## " becomes a heading, "- " a bullet, "- [ ] " a checkbox, **bold**,
 * *italic*, `code`, ~~struck~~, [links](…) and bare addresses (short, or a chip: see linkView), > quotes, --- rules, #tags (a chip, as everywhere in Jot),
 * @people (a name pill) and pictures: a line that is just `![](attachments/…)` shows the image.
 * Paste or drop an image to add it (a drop lands at the cursor; see ImageDrop); it's saved in the Jot folder's attachments/.
 * Typing @ suggests people; a new name can be added to People from there.
 * Return carries a list on; Return on an empty item ends it.
 */
import { autocompletion, type Completion, type CompletionContext } from '@codemirror/autocomplete';
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import { markdown, markdownKeymap } from '@codemirror/lang-markdown';
import { setTyping } from './actions';
import { Compartment, EditorSelection, EditorState, Facet, Prec, StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, drawSelection, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { blockHandles, moveBlockKeys } from './blockDrag';
import { URL_RE } from './links';
import { LinkWidget, linkHandling } from './linkView';
import { SelectionBar } from './FormatBar';
import { insertLink, setStyle, toggleList, toggleMark } from './formatting';
import { IMAGE_LINE, imageFiles, NoteImage, saveImages } from './NoteImage';
import { allTemplates, insertTemplate } from './templates';
import { initials, MENTION_RE, personColor, personFor, tagColor, type Person } from './store';

/** Everyone in People, for mention pills and @ suggestions. */
const NOBODY: Person[] = [];
const peopleFacet = Facet.define<Person[], Person[]>({ combine: (v) => v[0] ?? [] });

/** A to-do written as a checklist line, as the line shows it: its date, and whether it reminds. */
export type LinkedTodo = { done: boolean; label?: string; late?: boolean; remind?: boolean };
/** The to-dos a meeting's checklist lines stand for, and what their hover buttons do. */
export type LinkedTodos = {
  get: (id: string) => LinkedTodo | undefined;
  tool: (id: string, tool: 'date' | 'remind' | 'open', at: DOMRect) => void;
  /** The cursor left a new action line: make its to-do now. */
  relink: () => void;
};
const linkedFacet = Facet.define<LinkedTodos | null, LinkedTodos | null>({ combine: (v) => v[0] ?? null });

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
    const color = this.name ? personColor(this.handle) : '#8e8e93';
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
/** A checklist item. In a meeting it may carry its to-do's id (see actions.ts), hidden along with the box. */
const TASK = /^(\s*)([-*+]) \[([ xX])\] (?:<!-- todo:([\w-]+) --> ?)?/;
const BULLET = /^(\s*)([-*+]) (?!\[[ xX]\] )/;
const NUMBERED = /^(\s*)(\d+)[.)] /;
/** How wide one space of a list item's indentation is drawn (two spaces: one level, about a bullet's width). */
const LEAD_PX = 11;
const QUOTE = /^(\s*)> ?/;
const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const FENCE = /^\s*(```|~~~)/;

const hide = Decoration.replace({});
/** Tables: a row is `| a | b |`; the second line, `| --- | :-: |`, says it's a table (and how columns align). */
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEP = /^\s*\|(\s*:?-+:?\s*\|)+\s*$/;

/** Where the cells of a table row are: [from, to] of each cell's text, between its pipes. */
function tableCells(text: string): [number, number][] {
  const pipes: number[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') i++;
    else if (text[i] === '|') pipes.push(i);
  }
  const out: [number, number][] = [];
  for (let k = 0; k + 1 < pipes.length; k++) out.push([pipes[k] + 1, pipes[k + 1]]);
  return out;
}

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
    // The gap after the box is inside the widget, so on an empty line the cursor waits where the text starts.
    const w = document.createElement('span');
    w.className = 'md-check-wrap';
    const b = document.createElement('button');
    w.append(b);
    b.type = 'button';
    b.className = this.done ? 'md-check on' : 'md-check';
    b.setAttribute('aria-label', this.done ? 'Mark as not done' : 'Mark as done');
    b.addEventListener('mousedown', (e) => {
      e.preventDefault();
      // Flip the character inside [ ] — the text stays markdown.
      view.dispatch({ changes: { from: this.at, to: this.at + 1, insert: this.done ? ' ' : 'x' } });
    });
    return w;
  }
  ignoreEvent() {
    return true;
  }
}

const TOOL_ICONS = {
  date: '<rect x="2.5" y="3.5" width="11" height="10" rx="2"/><path d="M2.5 7h11M5.5 2v3M10.5 2v3"/>',
  remind: '<path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3Z"/><path d="M6.5 14a1.6 1.6 0 0 0 3 0"/>',
  open: '<path d="M6 3.5h6.5V10M12.5 3.5 4 12"/>',
};
const svg = (path: string, size: number) => `<svg viewBox="0 0 16 16" width="${size}" height="${size}" aria-hidden="true">${path}</svg>`;

/** At the end of a checklist line that's a to-do: its date, and (on hover) the to-do's date, reminder and open buttons. */
class LinkedTools extends WidgetType {
  constructor(
    readonly id: string,
    readonly todo: LinkedTodo,
    /** The line you're typing in: no buttons on it. */
    readonly typing: boolean,
  ) {
    super();
  }
  eq(o: LinkedTools) {
    return o.id === this.id && o.typing === this.typing && JSON.stringify(o.todo) === JSON.stringify(this.todo);
  }
  toDOM(view: EditorView) {
    const s = document.createElement('span');
    s.className = 'md-todo-tools';
    const { label, late, remind, done } = this.todo;
    if (label) {
      const d = document.createElement('span');
      d.className = late ? 'md-due late' : 'md-due';
      d.innerHTML = `${svg(remind ? TOOL_ICONS.remind : TOOL_ICONS.date, 11)}${label.replace(/</g, '&lt;')}`;
      s.append(d);
    }
    if (!done && !this.typing) {
      const btns = document.createElement('span');
      btns.className = 'md-todo-btns';
      const titles = { date: 'Set a date', remind: remind ? 'Change reminder' : 'Remind me', open: 'Show in To-Dos' } as const;
      for (const k of ['date', 'remind', 'open'] as const) {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = titles[k];
        b.setAttribute('aria-label', titles[k]);
        b.innerHTML = svg(TOOL_ICONS[k], 14);
        b.addEventListener('mousedown', (e) => {
          e.preventDefault();
          e.stopPropagation();
          view.state.facet(linkedFacet)?.tool(this.id, k, b.getBoundingClientRect());
        });
        btns.append(b);
      }
      s.append(btns);
    }
    return s;
  }
  ignoreEvent() {
    return true;
  }
}

/** The checklist line the cursor is in, when it isn't a to-do yet and has text. */
function actionBeingWritten(state: EditorState, focused: boolean) {
  const sel = state.selection.main;
  if (!focused || !sel.empty) return null;
  const line = state.doc.lineAt(sel.head);
  const t = TASK.exec(line.text);
  return t && !t[4] && line.text.length > t[0].length ? { line: line.number, text: line.text } : null;
}

/** Faint text where something goes. */
class Hint extends WidgetType {
  constructor(readonly text: string) {
    super();
  }
  eq(o: Hint) {
    return o.text === this.text;
  }
  toDOM() {
    const s = document.createElement('span');
    s.className = 'md-hint';
    s.textContent = this.text;
    return s;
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

/**
 * What's drawn over the text, and which hidden bits the cursor treats as one piece:
 *   atomic  — hidden markdown and widgets (a heading's "## ", a bullet, **…**): the cursor steps over them.
 *   pairs   — the hidden markers around bold, italic and so on, so Backspace can delete the letter next
 *             to a marker instead of the marker (which would leave a stray "**").
 */
type Drawn = { decos: DecorationSet; atomic: DecorationSet; pairs: { open: [number, number]; close: [number, number] }[] };

/**
 * Inline marks: **bold**, _italic_, `code`, ~~strike~~, ==highlight==, <u>underline</u>, [text](url), bare URLs,
 * @people and #tags. The markers stay hidden while you edit (formatting is undone with its shortcut);
 * only a link or an @mention you're touching shows as typed, so it can be edited.
 */
function inline(text: string, from: number, cursor: number | null, out: Range<Decoration>[], atomic: Range<Decoration>[], pairs: Drawn['pairs'], people: Person[]) {
  const mark = (cls: string, a: number, b: number) => out.push(Decoration.mark({ class: cls }).range(from + a, from + b));
  const conceal = (a: number, b: number) => {
    if (b <= a) return;
    out.push(hide.range(from + a, from + b));
    atomic.push(hide.range(from + a, from + b));
  };
  const touching = (a: number, b: number) => cursor !== null && cursor >= from + a && cursor <= from + b;
  /** A mark between an opening and closing marker of these lengths, both hidden. */
  const wrap = (cls: string, i: number, len: number, open: number, close: number) => {
    mark(cls, i + open, i + len - close);
    conceal(i, i + open);
    conceal(i + len - close, i + len);
    pairs.push({ open: [from + i, from + i + open], close: [from + i + len - close, from + i + len] });
  };
  const code: [number, number][] = [];
  for (const m of text.matchAll(/`([^`]+)`/g)) {
    code.push([m.index!, m.index! + m[0].length]);
    wrap('md-code', m.index!, m[0].length, 1, 1);
  }
  const inCode = (i: number) => code.some(([a, b]) => i >= a && i < b);
  for (const m of text.matchAll(/\*\*([^*\n]+?)\*\*|__([^_\n]+?)__/g)) if (!inCode(m.index!)) wrap('md-strong', m.index!, m[0].length, 2, 2);
  for (const m of text.matchAll(/(^|[^*\w])\*([^*\s][^*\n]*?)\*(?![*\w])|(^|[^_\w])_([^_\s][^_\n]*?)_(?![_\w])/g)) {
    const i = m.index! + (m[1] ?? m[3] ?? '').length;
    if (!inCode(i)) wrap('md-em', i, (m[2] ?? m[4]).length + 2, 1, 1);
  }
  for (const m of text.matchAll(/==([^=\n]+?)==/g)) if (!inCode(m.index!)) wrap('md-hl', m.index!, m[0].length, 2, 2);
  for (const m of text.matchAll(/<u>([^<\n]+?)<\/u>/g)) if (!inCode(m.index!)) wrap('md-u', m.index!, m[0].length, 3, 4);
  for (const m of text.matchAll(/~~([^~\n]+?)~~/g)) if (!inCode(m.index!)) wrap('md-strike', m.index!, m[0].length, 2, 2);
  const linked: [number, number][] = [];
  for (const m of text.matchAll(/\[([^\]\n]+)\]\(([^)\s]+)\)/g)) {
    const i = m.index!;
    if (inCode(i)) continue;
    linked.push([i, i + m[0].length]);
    out.push(Decoration.mark({ class: 'md-link', attributes: { 'data-url': m[2] } }).range(from + i + 1, from + i + 1 + m[1].length));
    // The address shows while the cursor is in the link, so it can be changed.
    if (touching(i, i + m[0].length)) continue;
    out.push(hide.range(from + i, from + i + 1), hide.range(from + i + 1 + m[1].length, from + i + m[0].length));
  }
  // A bare address: short, or a chip for tools Jot knows (see linkView), and as typed while you're on it.
  for (const m of text.matchAll(URL_RE)) {
    const i = m.index! + m[1].length;
    const end = i + m[2].length;
    if (inCode(i) || linked.some(([a, b]) => i >= a && i < b)) continue;
    if (touching(i, end)) out.push(Decoration.mark({ class: 'md-link', attributes: { 'data-url': m[2] } }).range(from + i, from + end));
    else {
      const link = Decoration.replace({ widget: new LinkWidget(m[2]) }).range(from + i, from + end);
      out.push(link);
      atomic.push(link);
    }
  }
  // @people: a name pill; the @handle as typed while the cursor is on it (so suggestions work as you type).
  for (const m of text.matchAll(MENTION_RE)) {
    const i = m.index! + m[1].length;
    if (inCode(i)) continue;
    const end = i + 1 + m[2].length;
    if (touching(i, end)) mark('md-mention-raw', i, end);
    else {
      const pill = Decoration.replace({ widget: new MentionWidget(m[2], personFor(people, m[2])?.name ?? null) }).range(from + i, from + end);
      out.push(pill);
      atomic.push(pill);
    }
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

/** The hidden markdown at the start of a line ("## ", "> ", "- ", "- [ ] "), as [from, to]. */
export function prefixRange(line: { from: number; text: string }): [number, number] | null {
  const h = HEADING.exec(line.text);
  if (h) return [line.from, line.from + h[0].length];
  const t = TASK.exec(line.text) ?? BULLET.exec(line.text) ?? QUOTE.exec(line.text);
  return t ? [line.from + t[1].length, line.from + t[0].length] : null;
}

/** A line of plain writing: not a heading, list item, quote, table, picture, rule or fence. */
const isPlain = (t: string) => !!t.trim() && !HEADING.test(t) && !TASK.test(t) && !BULLET.test(t) && !NUMBERED.test(t) && !QUOTE.test(t) && !TABLE_ROW.test(t) && !IMAGE_LINE.test(t) && !RULE.test(t) && !FENCE.test(t);

function decorate(view: EditorView): Drawn {
  const out: Range<Decoration>[] = [];
  const atomic: Range<Decoration>[] = [];
  const pairs: Drawn['pairs'] = [];
  const { state } = view;
  const cursor = view.hasFocus && state.selection.main.empty ? state.selection.main.head : null;
  const people = state.facet(peopleFacet);
  const linked = state.facet(linkedFacet);
  // Code fences can start above what's visible, so scan from the top.
  let fenced = false;
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n);
    const text = line.text;
    const lineClass = (cls: string) => out.push(Decoration.line({ class: cls }).range(line.from));
    const replace = (a: number, b: number, deco: Decoration = hide) => {
      out.push(deco.range(a, b));
      atomic.push(deco.range(a, b));
    };
    if (FENCE.test(text)) {
      fenced = !fenced;
      lineClass('md-fence');
      continue;
    }
    if (fenced) {
      lineClass('md-codeblock');
      continue;
    }
    // Spacing by what's around a line, so gaps stay even however many empty lines were typed: an empty line is a
    // short pause and any more after it add nothing (unless you're on one), a heading after a pause keeps the same
    // gap above it, and a paragraph after a paragraph gets a little air.
    const before = n > 1 ? state.doc.line(n - 1).text : null;
    const afterBlank = before !== null && !before.trim();
    if (!text.trim()) {
      if (cursor === null || cursor < line.from || cursor > line.to) lineClass(afterBlank ? 'md-blank md-blank-more' : 'md-blank');
      continue;
    }
    if (afterBlank) lineClass('md-after-blank');
    else if (before !== null && isPlain(before) && isPlain(text)) lineClass('md-para-next');
    if (IMAGE_LINE.test(text)) continue; // drawn as the picture (see `pictures` below)
    // A table: drawn as a grid you type straight into; the pipes and the --- line are hidden.
    if (TABLE_ROW.test(text) && n < state.doc.lines && TABLE_SEP.test(state.doc.line(n + 1).text)) {
      let end = n + 1;
      while (end < state.doc.lines && TABLE_ROW.test(state.doc.line(end + 1).text)) end++;
      const sepLine = state.doc.line(n + 1);
      const align = tableCells(sepLine.text).map(([a, b]) => {
        const c = sepLine.text.slice(a, b).trim();
        return c.endsWith(':') ? (c.startsWith(':') ? 'center' : 'right') : 'left';
      });
      // Columns share the width by how much they hold.
      const rows: { line: { from: number; to: number; text: string }; cells: [number, number][] }[] = [];
      const longest = align.map(() => 3);
      for (let k = n; k <= end; k++) {
        if (k === n + 1) continue;
        const l = state.doc.line(k);
        const cells = tableCells(l.text);
        cells.forEach(([a, b], i) => i < longest.length && (longest[i] = Math.max(longest[i], Math.min(40, l.text.slice(a, b).trim().length))));
        rows.push({ line: l, cells });
      }
      // Short columns keep their words on one line; the rest of the width goes by how much each holds.
      const width = longest.map((w) => `flex:${w} 1 0;min-width:calc(${Math.min(w, 12)}ch + 20px)`);
      out.push(Decoration.line({ class: 'md-tsep' }).range(sepLine.from));
      if (sepLine.to > sepLine.from) replace(sepLine.from, sepLine.to);
      rows.forEach(({ line: l, cells }, r) => {
        out.push(Decoration.line({ class: `md-tr${r === 0 ? ' md-thead' : ''}${r === rows.length - 1 ? ' md-tlast' : ''}` }).range(l.from));
        let prev = 0;
        cells.forEach(([a, b], i) => {
          // The cell's own text, without the spaces round it (a blank cell keeps its spaces to type in).
          const body = l.text.slice(a, b);
          const lead = body.length - body.trimStart().length;
          const [ta, tb] = body.trim() ? [a + lead, a + body.trimEnd().length] : [a, b];
          if (ta > prev) replace(l.from + prev, l.from + ta); // the pipe (and spaces, and anything before the first)
          prev = tb;
          if (i >= width.length) {
            if (tb > ta) replace(l.from + ta, l.from + tb); // extra cells beyond the header aren't drawn
            return;
          }
          const style = `${width[i]};text-align:${align[i]}`;
          if (tb > ta) out.push(Decoration.mark({ class: 'md-td', attributes: { style } }).range(l.from + ta, l.from + tb));
          inline(l.text.slice(ta, tb), l.from + ta, cursor, out, atomic, pairs, people);
        });
        if (l.to > l.from + prev) replace(l.from + prev, l.to);
      });
      n = end;
      continue;
    }
    if (RULE.test(text)) {
      replace(line.from, line.to, Decoration.replace({ widget: new Rule() }));
      continue;
    }
    let start = 0;
    const h = HEADING.exec(text);
    if (h) {
      lineClass(`md-h md-h${h[1].length}`);
      replace(line.from, line.from + h[0].length);
      start = h[0].length;
    } else {
      const q = QUOTE.exec(text);
      if (q) {
        lineClass('md-quote');
        replace(line.from + q[1].length, line.from + q[0].length);
      }
      const t = TASK.exec(text);
      const b = !t && BULLET.exec(text);
      const num = !t && !b && NUMBERED.exec(text);
      // A list item hangs: its wrapped lines start under its text, not under its bullet. Leading
      // indentation gets a fixed width so nested items line up the same way.
      const hang = (cls: string, lead: string, marker: string) => {
        const px = [...lead].reduce((n, c) => n + (c === '\t' ? 4 : 1), 0) * LEAD_PX;
        if (lead) out.push(Decoration.mark({ class: 'md-lead', attributes: { style: `width:${px}px` } }).range(line.from, line.from + lead.length));
        out.push(Decoration.line({ class: `${cls} md-hang`, attributes: { style: `--hang:calc(${px}px + ${marker})` } }).range(line.from));
      };
      if (t) {
        const done = t[3] !== ' ';
        // A meeting's action: the line is the to-do, so it looks like one (an indigo box, its date, its buttons).
        const todo = t[4] ? linked?.get(t[4]) : undefined;
        // The line being written in a meeting is an action too, though its to-do is made when you leave it.
        const here = cursor !== null && cursor >= line.from && cursor <= line.to;
        hang(`${done ? 'md-task md-done' : 'md-task'}${todo || (linked && here) ? ' md-todo' : ''}`, t[1], '22px');
        replace(line.from + t[1].length, line.from + t[0].length, Decoration.replace({ widget: new Check(done, line.from + t[1].length + 3) }));
        if (todo && t[4]) out.push(Decoration.widget({ widget: new LinkedTools(t[4], todo, here), side: 1 }).range(line.to));
        // An empty action, being written: a hint where its text goes.
        if (linked && line.to === line.from + t[0].length && cursor === line.to) out.push(Decoration.widget({ widget: new Hint('An action for To-Dos'), side: 1 }).range(line.to));
        start = t[0].length;
      } else if (b) {
        hang('md-li', b[1], '22px');
        replace(line.from + b[1].length, line.from + b[0].length, Decoration.replace({ widget: new Bullet() }));
        start = b[0].length;
      } else if (num) {
        hang('md-li md-ol', num[1], '1.75em');
        out.push(Decoration.mark({ class: 'md-num' }).range(line.from + num[1].length, line.from + num[0].length));
        start = num[0].length;
      }
    }
    inline(text.slice(start), line.from + start, cursor, out, atomic, pairs, people);
  }
  return { decos: Decoration.set(out, true), atomic: Decoration.set(atomic, true), pairs };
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

const pictures = StateField.define<DecorationSet>({
  create: (state) => pictureDecos(state),
  update: (v, tr) => (tr.docChanged ? pictureDecos(tr.state) : v),
  provide: (f) => [EditorView.decorations.from(f), EditorView.atomicRanges.of((view) => view.state.field(f))],
});

/** Saves pasted or dropped images and puts each on its own line at `at`. */
export async function insertImages(view: EditorView, files: File[], at: number, prefix: string) {
  const lines = await saveImages(files, prefix);
  if (!lines.length) return;
  const doc = view.state.doc;
  const pos = Math.min(at, doc.length);
  const line = doc.lineAt(pos);
  // Own lines, and a line after the last picture to carry on writing in.
  const lead = pos > line.from ? '\n' : '';
  const insert = lead + lines.join('\n') + (pos < line.to || pos === doc.length ? '\n' : '');
  view.dispatch({ changes: { from: pos, insert }, selection: { anchor: pos + insert.length }, scrollIntoView: true });
  view.focus();
  flashPictures(view, pos + lead.length, pos + lead.length + lines.join('\n').length);
}

/** A short blue ring round pictures that just arrived. */
function flashPictures(view: EditorView, from: number, to: number) {
  requestAnimationFrame(() => {
    for (const el of view.contentDOM.children) {
      if (!(el instanceof HTMLElement) || !el.classList.contains('md-image')) continue;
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
const dropMark = StateField.define<DecorationSet>({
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

function imageInput(prefix: { current: string }) {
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

const livePreview = ViewPlugin.fromClass(
  class {
    drawn: Drawn;
    constructor(view: EditorView) {
      this.drawn = decorate(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || u.startState.facet(linkedFacet) !== u.state.facet(linkedFacet)) this.drawn = decorate(u.view);
    }
  },
  {
    decorations: (v) => v.drawn.decos,
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.drawn.atomic ?? Decoration.none),
  },
);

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

const SLASH_ICONS: Record<string, string> = {
  todo: '<rect x="2.5" y="2.5" width="11" height="11" rx="3"/><path d="m5.5 8 1.8 1.8 3.2-3.6"/>',
  heading: '<path d="M3.5 3v10M10.5 3v10M3.5 8h7M13 6.5V13"/>',
  bullet: '<path d="M6 4h7.5M6 8h7.5M6 12h7.5"/><circle cx="3" cy="4" r=".6"/><circle cx="3" cy="8" r=".6"/><circle cx="3" cy="12" r=".6"/>',
  number: '<path d="M6.5 4h7M6.5 8h7M6.5 12h7M2.5 3l1-.5v3M2.3 9.5c.3-.6 1.7-.6 1.7.3 0 .6-1.7 1.2-1.7 1.7h1.8"/>',
  table: '<rect x="2.5" y="3" width="11" height="10" rx="2"/><path d="M2.5 6.5h11M7 6.5V13"/>',
  divider: '<path d="M2.5 8h11"/>',
  template: '<path d="M9.5 2H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2V5.5Z"/><path d="M9.5 2v3.5H13"/>',
};
type SlashItem = Completion & { icon?: string };

/** The kinds of line "/" offers: what it's called, other words that find it, and what it puts at the start of the line. */
const BLOCKS: { id: string; label: string; words: string; hint: string; insert: string; caret?: number }[] = [
  { id: 'todo', label: 'To-Do', words: 'todo to-do action task check checklist box', hint: '⌘⇧9', insert: '- [ ] ' },
  { id: 'heading', label: 'Heading', words: 'heading title h2 h3', hint: '##', insert: '## ' },
  { id: 'bullet', label: 'Bulleted list', words: 'bulleted list bullets ul', hint: '-', insert: '- ' },
  { id: 'number', label: 'Numbered list', words: 'numbered list ordered ol 1.', hint: '1.', insert: '1. ' },
  { id: 'table', label: 'Table', words: 'table grid', hint: '', insert: '|  |  |\n| --- | --- |\n|  |  |', caret: 2 },
  { id: 'divider', label: 'Divider', words: 'divider rule line separator hr', hint: '---', insert: '---\n' },
];

/**
 * "/" at the start of a line or a list item: the kinds of line first (To-Do, already picked, so "/" then Return makes one), then
 * templates. "/to", "/action", "/retro" narrow it; Esc leaves the "/" as text.
 */
function slashSource(ctx: CompletionContext) {
  // At the start of a line, or of a list item (a fresh bullet, number or box): not mid-sentence, as in "and/or".
  const word = ctx.matchBefore(/^\s*(?:[-*+] (?:\[[ xX]\] )?|\d+[.)] )?\/[\p{L}\d :&()/+.-]*$/u);
  if (!word) return null;
  const slash = word.text.indexOf('/');
  const q = word.text.slice(slash + 1).trim().toLowerCase();
  if (q.length > 40) return null;
  const from = word.from + slash;
  const line = ctx.state.doc.lineAt(ctx.pos);
  // In a meeting a box is an action, also in To-Dos; anywhere else it's a plain checklist.
  const meeting = !!ctx.state.facet(linkedFacet);
  const blocks: SlashItem[] = BLOCKS.filter((b) => !q || b.label.toLowerCase().startsWith(q) || b.words.split(' ').some((w) => w.startsWith(q))).map((b) => ({
    label: b.id === 'todo' && !meeting ? 'Checklist' : b.label,
    detail: b.id === 'todo' && meeting ? 'An action, also in To-Dos' : b.hint,
    icon: b.id,
    boost: 10,
    apply: (view: EditorView, _c: Completion, _from: number, to: number) => {
      // The line's own marker goes: picking To-Do on a bullet makes it a box, Heading makes it a heading.
      const lead = /^\s*/.exec(line.text)![0];
      view.dispatch({ changes: { from: line.from + lead.length, to, insert: b.insert }, selection: { anchor: line.from + lead.length + (b.caret ?? b.insert.length) } });
    },
  }));
  const templates: SlashItem[] = allTemplates()
    .filter((t) => !q || t.name.toLowerCase().includes(q) || t.group.toLowerCase().includes(q))
    .map((t) => ({
      label: t.name,
      detail: t.group,
      icon: 'template',
      section: { name: 'Templates', rank: 1 },
      apply: (view: EditorView, _c: Completion, _from: number, to: number) => insertTemplate(view, t, line.from, to),
    }));
  const options = [...blocks, ...templates];
  if (!options.length) return null;
  return { from, filter: false, options };
}

/** The icon in front of a "/" menu item. */
const slashIcon = {
  render(c: Completion) {
    const id = (c as SlashItem).icon;
    if (!id) return null;
    const s = document.createElement('span');
    s.className = `cm-slash-icon ${id}`;
    s.innerHTML = `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true">${SLASH_ICONS[id]}</svg>`;
    return s;
  },
  position: 20,
};

/** "[]" then Space at the start of a line makes a checklist box, as "- [ ] " does. */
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

// The editor you were last in, for the toolbar at the top of the note; and each editor's picture-name prefix.
let last: EditorView | null = null;
const watchers = new Set<() => void>();
const prefixes = new WeakMap<EditorView, { current: string }>();
const visited = new WeakSet<EditorView>();
export const lastEditor = () => (last && last.dom.isConnected ? last : null);
/** Has this editor ever had the cursor in it? (Else a dropped picture goes at the end.) */
export const beenIn = (v: EditorView) => visited.has(v);
export const imagePrefixOf = (v: EditorView) => prefixes.get(v)?.current ?? '';
/** Called whenever the editor you're in, its selection or its text changes. Returns an unsubscribe. */
export function subscribeEditors(fn: () => void) {
  watchers.add(fn);
  return () => void watchers.delete(fn);
}
const notify = () => watchers.forEach((f) => f());

/** focus(at): put the cursor at that place in the text (else wherever it was). */
export type MarkdownEditorHandle = { focus(at?: number): void };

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
    /** A meeting's to-dos: its checklist lines that are to-dos show as them. */
    todos?: LinkedTodos;
  }
>(function MarkdownEditor({ value, onChange, placeholder, className, label, people = NOBODY, onAddPerson, imagePrefix = '', todos }, ref) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const changed = useRef(onChange);
  changed.current = onChange;
  const adder = useRef(onAddPerson);
  adder.current = onAddPerson;
  const peopleSlot = useRef(new Compartment());
  const todosSlot = useRef(new Compartment());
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
    const left = Math.max(8, Math.min(a.left, window.innerWidth - 420));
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
          peopleSlot.current.of(peopleFacet.of(people)),
          todosSlot.current.of(linkedFacet.of(todos ?? null)),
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
            if (u.focusChanged || ((u.docChanged || u.selectionSet) && u.view.hasFocus)) {
              placeBubble.current();
              notify();
            }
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

  useImperativeHandle(ref, () => ({
    focus: (at?: number) => {
      const v = view.current;
      if (!v) return;
      if (at !== undefined && at >= 0 && at <= v.state.doc.length) v.dispatch({ selection: { anchor: at }, scrollIntoView: true });
      v.focus();
    },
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
