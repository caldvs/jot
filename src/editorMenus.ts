/** What the editor suggests as you type: @people, and the "/" menu of blocks. */
import type { Completion, CompletionContext } from '@codemirror/autocomplete';
import { EditorView } from '@codemirror/view';
import { insertFiles, insertImages, insertLines } from './editorPictures';
import { linkTo } from './fileLinks';
import { folder } from './folder';
import { imagePrefixOf } from './MarkdownEditor';
import { IMAGE_EXT } from './NoteImage';
import { linkedFacet, peopleFacet } from './liveMarkdown';

export function mentionSource(addPerson: { current?: (name: string) => string | null }) {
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
  quote: '<path d="M3.5 3v10"/><path d="M7 5h6.5M7 8h6.5M7 11h4.5"/>',
  code: '<path d="m5.5 4.5-3 3.5 3 3.5M10.5 4.5l3 3.5-3 3.5"/>',
  picture: '<rect x="2" y="3" width="12" height="10" rx="2.2"/><circle cx="5.8" cy="6.6" r="1.1"/><path d="m2.3 11.6 3.2-2.8 2.4 2 2-1.6 3.8 3.1"/>',
  file: '<path d="M4.5 1.8h4.8l3.2 3.2v8.2a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V2.8a1 1 0 0 1 1-1Z"/><path d="M9.3 1.8V5h3.2"/>',
};
type SlashItem = Completion & { icon?: string };

/** The kinds of line "/" offers: what it's called, other words that find it, and what it puts at the start of the line. */
const BLOCKS: { id: string; label: string; words: string; hint: string; insert: string; caret?: number }[] = [
  { id: 'todo', label: 'To-Do', words: 'todo to-do action task check checklist box', hint: '⌘⇧9', insert: '- [ ] ' },
  { id: 'heading', label: 'Heading', words: 'heading title h2 h3', hint: '##', insert: '## ' },
  { id: 'bullet', label: 'Bulleted list', words: 'bulleted list bullets ul', hint: '-', insert: '- ' },
  { id: 'number', label: 'Numbered list', words: 'numbered list ordered ol 1.', hint: '1.', insert: '1. ' },
  { id: 'quote', label: 'Quote', words: 'quote blockquote citation', hint: '>', insert: '> ' },
  { id: 'code', label: 'Code block', words: 'code block snippet pre', hint: '```', insert: '```\n\n```', caret: 4 },
  { id: 'picture', label: 'Picture', words: 'picture image photo screenshot img', hint: '', insert: '' },
  { id: 'file', label: 'File', words: 'file pdf document doc attach attachment link spreadsheet', hint: '', insert: '' },
  { id: 'table', label: 'Table', words: 'table grid', hint: '', insert: '|  |  |\n| --- | --- |\n|  |  |', caret: 2 },
  { id: 'divider', label: 'Divider', words: 'divider rule line separator hr', hint: '---', insert: '---\n' },
];

/**
 * "/" at the start of a line or a list item: the kinds of line (To-Do, already picked, so "/" then Return makes one).
 * "/to", "/head" narrow it; Esc leaves the "/" as text.
 */
export function slashSource(ctx: CompletionContext) {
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
      if (b.id === 'picture') return pickPictures(view, line.from + lead.length, to);
      if (b.id === 'file') return pickFiles(view, line.from + lead.length, to);
      view.dispatch({ changes: { from: line.from + lead.length, to, insert: b.insert }, selection: { anchor: line.from + lead.length + (b.caret ?? b.insert.length) } });
    },
  }));
  const options = blocks;
  if (!options.length) return null;
  return { from, filter: false, options };
}

/**
 * The note tools bar's blocks (a table, a picture): on the cursor's line if it's empty, else on a new line after it,
 * just as picking it from "/" would.
 */
export function insertBlock(view: EditorView, id: 'table' | 'picture') {
  const b = BLOCKS.find((x) => x.id === id)!;
  const line = view.state.doc.lineAt(view.state.selection.main.head);
  let at = line.from;
  if (line.text.trim()) {
    view.dispatch({ changes: { from: line.to, insert: '\n' } });
    at = line.to + 1;
  }
  if (id === 'picture') {
    view.dispatch({ selection: { anchor: at } });
    view.focus();
    return pickPictures(view, at, at);
  }
  view.dispatch({ changes: { from: at, to: view.state.doc.lineAt(at).to, insert: b.insert }, selection: { anchor: at + (b.caret ?? b.insert.length) }, scrollIntoView: true });
  view.focus();
}

/** Takes the typed "/…" away, then asks for pictures to put there. */
function pickPictures(view: EditorView, from: number, to: number) {
  view.dispatch({ changes: { from, to }, selection: { anchor: from } });
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = Object.keys(IMAGE_EXT).join(',');
  input.multiple = true;
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    if (files.length) insertImages(view, files, view.state.selection.main.head, imagePrefixOf(view));
  };
  input.click();
}

/**
 * Takes the typed "/…" away, then asks for files to link there. The Mac app links them where they are (`~/…`);
 * in the browser, which can't see where a file is, they're copied into attachments/.
 */
function pickFiles(view: EditorView, from: number, to: number) {
  view.dispatch({ changes: { from, to }, selection: { anchor: from } });
  if (folder?.pickFiles) {
    const f = folder;
    void Promise.all([f.pickFiles!(), f.home()]).then(([paths, home]) => {
      if (paths.length) insertLines(view, paths.map((p) => linkTo(p, home)), view.state.selection.main.head);
    });
    return;
  }
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    if (files.length) insertFiles(view, files, view.state.selection.main.head, imagePrefixOf(view));
  };
  input.click();
}

/** The icon in front of a "/" menu item. */
export const slashIcon = {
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
