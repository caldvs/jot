/**
 * How a note's markdown is drawn while you write: every line but the one you're on shows formatted
 * (headings, bullets, checkboxes, quotes, rules, tables, inline marks, #tags, @people, links, linked files).
 * Used by MarkdownEditor.
 */
import { EditorState, Facet, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view';
import { filePath, isFileAddress } from './fileLinks';
import { fileDirFacet, FileWidget } from './fileView';
import { URL_RE } from './links';
import { LinkWidget } from './linkView';
import { IMAGE_LINE } from './NoteImage';
import { initials, MENTION_RE, personColor, personFor, tagColor, type Person } from './store';

/** Everyone in People, for mention pills and @ suggestions. */
export const NOBODY: Person[] = [];
export const peopleFacet = Facet.define<Person[], Person[]>({ combine: (v) => v[0] ?? [] });

/** A to-do written as a checklist line, as the line shows it: its date, and whether it reminds. */
export type LinkedTodo = { done: boolean; label?: string; late?: boolean; remind?: boolean };
/** The to-dos a meeting's checklist lines stand for, and what their hover buttons do. */
export type LinkedTodos = {
  get: (id: string) => LinkedTodo | undefined;
  tool: (id: string, tool: 'date' | 'remind' | 'open', at: DOMRect) => void;
  /** The cursor left a new action line: make its to-do now. */
  relink: () => void;
};
export const linkedFacet = Facet.define<LinkedTodos | null, LinkedTodos | null>({ combine: (v) => v[0] ?? null });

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

export const HEADING = /^(#{1,6}) /;
/** A checklist item. In a meeting it may carry its to-do's id (see actions.ts), hidden along with the box. */
const TASK = /^(\s*)([-*+]) \[([ xX])\] (?:<!-- todo:([\w-]+) --> ?)?/;
const BULLET = /^(\s*)([-*+]) (?!\[[ xX]\] )/;
const NUMBERED = /^(\s*)(\d+)[.)] /;
/** How wide one space of a list item's indentation is drawn (two spaces: one level, about a bullet's width). */
const LEAD_PX = 11;
export const QUOTE = /^(\s*)> ?/;
export const RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;
export const FENCE = /^\s*(```|~~~)/;

const hide = Decoration.replace({});
/** Tables: a row is `| a | b |`; the second line, `| --- | :-: |`, says it's a table (and how columns align). */
export const TABLE_ROW = /^\s*\|.*\|\s*$/;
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
export function actionBeingWritten(state: EditorState, focused: boolean) {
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
function inline(text: string, from: number, cursor: number | null, out: Range<Decoration>[], atomic: Range<Decoration>[], pairs: Drawn['pairs'], people: Person[], dir: string) {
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
  for (const m of text.matchAll(/\[([^\]\n]+)\]\((<[^<>\n]+>|[^)\s]+)\)/g)) {
    const i = m.index!;
    if (inCode(i)) continue;
    linked.push([i, i + m[0].length]);
    // A file on this Mac: a chip (a card on a line of its own) that opens it; as typed while the cursor is on it.
    if (isFileAddress(m[2])) {
      if (touching(i, i + m[0].length)) {
        mark('md-link md-file-raw', i + 1, i + 1 + m[1].length);
        continue;
      }
      const card = text.trim() === m[0];
      const chip = Decoration.replace({ widget: new FileWidget(m[1], filePath(m[2], dir), card) }).range(from + i, from + i + m[0].length);
      out.push(chip);
      atomic.push(chip);
      continue;
    }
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
  const dir = state.facet(fileDirFacet);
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
      // Short columns keep their words on one line; the rest of the width goes by how much each holds. The minimum is
      // in em, not ch, so the bold header row gets the same widths as the rows under it; and it's never more than an
      // even share of the row, so a table with many columns still fits and every row lines up.
      const share = `calc(100% / ${longest.length})`;
      const width = longest.map((w) => `flex:${w} 1 0;min-width:min(calc(${Math.min(w, 12) * 0.55}em + 20px), ${share})`);
      out.push(Decoration.line({ class: 'md-tsep' }).range(sepLine.from));
      if (sepLine.to > sepLine.from) replace(sepLine.from, sepLine.to);
      rows.forEach(({ line: l, cells }, r) => {
        out.push(Decoration.line({ class: `md-tr${align.length > 6 ? ' md-twide' : ''}${r === 0 ? ' md-thead' : ''}${r === rows.length - 1 ? ' md-tlast' : ''}` }).range(l.from));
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
          // inclusive: a pill or link right at the cell's start or end ("Sign-off from @sam") stays inside the cell.
          if (tb > ta) out.push(Decoration.mark({ class: 'md-td', attributes: { style }, inclusive: true }).range(l.from + ta, l.from + tb));
          inline(l.text.slice(ta, tb), l.from + ta, cursor, out, atomic, pairs, people, dir);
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
    inline(text.slice(start), line.from + start, cursor, out, atomic, pairs, people, dir);
  }
  return { decos: Decoration.set(out, true), atomic: Decoration.set(atomic, true), pairs };
}

/** A picture in the text, drawn by NoteImage (click to enlarge, × to take it out of the note). */

export const livePreview = ViewPlugin.fromClass(
  class {
    drawn: Drawn;
    constructor(view: EditorView) {
      this.drawn = decorate(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.selectionSet || u.viewportChanged || u.focusChanged || u.startState.facet(linkedFacet) !== u.state.facet(linkedFacet) || u.startState.facet(fileDirFacet) !== u.state.facet(fileDirFacet)) this.drawn = decorate(u.view);
    }
  },
  {
    decorations: (v) => v.drawn.decos,
    provide: (plugin) => EditorView.atomicRanges.of((view) => view.plugin(plugin)?.drawn.atomic ?? Decoration.none),
  },
);

