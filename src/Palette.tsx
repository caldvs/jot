/**
 * ⌘K: jump to anything and do things without the mouse. Type to find a note, meeting, person or tag;
 * or start something: a note, an entry in a meeting, a to-do, a template in the note you're in.
 */
import { pathLabel, TOP } from './folders';
import { openingOn, replayOpening, setOpening } from './opening';
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import * as Icon from './icons';
import { lastEditor } from './MarkdownEditor';
import { personColor } from './People';
import { initials, noteText, plainTitle, shows, tagsOf, uid, type Data, type Todo } from './store';
import { placeKey, viewable } from './places';
import { canSaveTemplates, insertTemplate, saveTemplate, useTemplates } from './templates';
import type { View } from './App';

type Item = { id: string; section: string; label: string; sub?: string; icon: ReactNode; keys?: string; words?: string; run: () => void };

export type PaletteActions = {
  go: (v: View) => void;
  openNote: (id: string) => void;
  newEntry: (noteId: string) => void;
  newNote: (recurring: boolean) => void;
  openPerson: (id: string) => void;
  search: (q: string) => void;
  toggleSidebar: () => void;
  capture?: () => void;
  scratch?: () => void;
  /** Reminder notifications: whether they're on, turning them on or off, and a test one. */
  reminders: { on: boolean; toggle: () => void; test: () => void };
  /** Focus while typing (focusMode.ts): on or off. */
  focusTyping: { on: boolean; toggle: () => void };
};

const SECTIONS = ['Go to', 'Notes', 'Meetings', 'People', 'Tags', 'Templates', 'Create', 'More'];

/** How well `label` matches the typed words: 0 for not at all. Every word has to be in it. */
function score(text: string, words: string[]) {
  let s = 0;
  const t = text.toLowerCase();
  for (const w of words) {
    const i = t.indexOf(w);
    if (i < 0) return 0;
    s += i === 0 ? 3 : /[\s:/(-]/.test(t[i - 1]) ? 2 : 1;
  }
  return s;
}

export function Palette({ data, setData, onClose, actions }: { data: Data; setData: Dispatch<SetStateAction<Data>>; onClose: () => void; actions: PaletteActions }) {
  const [q, setQ] = useState('');
  const [pick, setPick] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const templates = useTemplates();
  // The note editor you were in, if any: templates go there.
  const editor = useMemo(() => lastEditor(), []);
  const done = (f: () => void) => () => {
    onClose();
    f();
  };

  const all = useMemo<Item[]>(() => {
    const items: Item[] = [];
    // Only the parts of Jot this space shows (see Spaces.tsx), each with its ⌘ key in this space.
    const sp = data.space;
    const meetings = shows(sp, 'meetings');
    const place = (id: string, label: string, v: View, icon: ReactNode) => viewable(v, data) && items.push({ id, section: 'Go to', label, icon, keys: placeKey(sp, v), run: done(() => actions.go(v)) });
    place('p-today', 'Today', { kind: 'today' }, <Icon.Calendar className="c-red" />);
    place('p-todos', 'To-Dos', { kind: 'todos', scope: { kind: 'all' } }, <Icon.Todos className="c-blue" />);
    place('p-log', 'Logbook', { kind: 'todos', scope: { kind: 'logbook' } }, <Icon.Logbook className="c-green" />);
    place('p-done', 'What I Did', { kind: 'done' }, <Icon.Clock className="c-indigo" />);
    place('p-scratches', 'Scratches', { kind: 'scratches' }, <Icon.Note className="c-orange" />);
    place('p-boards', 'Whiteboards', { kind: 'boards' }, <Icon.Whiteboard className="c-orange" />);
    place('p-notes', 'Meetings', { kind: 'notes' }, <Icon.Meetings className="c-indigo" />);
    for (const c of data.collections ?? []) place(`p-c-${c.id}`, pathLabel(data.collections ?? [], c.id), { kind: 'pages', collection: c.id }, <Icon.Folder width={15} height={15} className="tree-folder" />);
    const inNotes = new Map((data.collections ?? []).map((c) => [c.id, c]));
    place('p-people', 'People', { kind: 'people' }, <Icon.People className="c-purple" />);
    place('p-tpl', 'Templates', { kind: 'templates' }, <Icon.Template className="c-quiet" />);
    place('p-trash', 'Trash', { kind: 'trash' }, <Icon.Trash className="c-quiet" />);

    const byRecent = [...data.notes].sort((a, b) => b.updatedAt - a.updatedAt);
    for (const n of byRecent) {
      const title = n.title.trim() || 'Untitled';
      if (n.entries) {
        if (!meetings) continue;
        const last = n.entries.find((e) => e.body.trim())?.date;
        items.push({ id: `m-${n.id}`, section: 'Meetings', label: title, sub: last ? `last ${new Date(`${last}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : undefined, icon: <Icon.Repeat className="c-purple" />, run: done(() => actions.openNote(n.id)) });
        items.push({ id: `e-${n.id}`, section: 'Create', label: `New entry in ${title}`, words: 'meeting entry today', icon: <Icon.Plus className="c-purple" />, run: done(() => actions.newEntry(n.id)) });
      } else {
        const home = n.collection ? inNotes.get(n.collection) : undefined;
        const top = n.collection === TOP;
        if (!home && !top && !meetings) continue;
        items.push({ id: `n-${n.id}`, section: home || top ? 'Notes' : 'Meetings', label: title, sub: home ? pathLabel(data.collections ?? [], home.id) : undefined, words: noteText(n).slice(0, 400), icon: <Icon.Note className="c-orange" />, run: done(() => actions.openNote(n.id)) });
      }
    }
    if (shows(sp, 'people'))
      for (const p of data.people)
        items.push({
          id: `pp-${p.id}`,
          section: 'People',
          label: p.name,
          sub: `@${p.handle}`,
          words: p.handle,
          icon: (
            <span className="pal-av" style={{ background: personColor(p.handle) }}>
              {initials(p.name)}
            </span>
          ),
          run: done(() => actions.openPerson(p.id)),
        });
    const tags = [...new Set(data.notes.flatMap(tagsOf))].sort();
    for (const t of tags) items.push({ id: `t-${t}`, section: 'Tags', label: `#${t}`, icon: <Icon.Hash className="c-quiet" />, run: done(() => actions.go({ kind: 'notes', tag: t })) });
    if (editor && shows(sp, 'templates'))
      for (const t of templates)
        items.push({ id: `tp-${t.id}`, section: 'Templates', label: `Insert ${t.name}`, sub: t.group, words: 'template', icon: <Icon.Note className="c-quiet" />, run: done(() => insertTemplate(editor, t)) });
    // The text you were writing as a new template, named after its note; it opens in Templates to rename or tidy.
    if (editor && canSaveTemplates && shows(sp, 'templates') && editor.state.doc.length)
      items.push({
        id: 'tp-save',
        section: 'Templates',
        label: 'Save this text as a template',
        words: 'template new save',
        icon: <Icon.Template className="c-quiet" />,
        run: done(async () => {
          const title = editor.dom.closest('.editor-inner')?.querySelector<HTMLInputElement>('.note-title')?.value.trim();
          const id = await saveTemplate(title || 'Untitled', editor.state.doc.toString());
          window.dispatchEvent(new CustomEvent('jot:manage-templates', { detail: id }));
        }),
      });
    items.push({ id: 'c-note', section: 'Create', label: 'New note', icon: <Icon.Compose className="c-orange" />, run: done(() => actions.newNote(false)) });
    if (meetings) items.push({ id: 'c-recur', section: 'Create', label: 'New regular meeting', words: 'recurring meeting 1:1 weekly', icon: <Icon.Repeat className="c-purple" />, run: done(() => actions.newNote(true)) });
    if (actions.capture) items.push({ id: 'x-capture', section: 'More', label: 'Quick capture', sub: 'from any app', keys: '⌃⌥J', icon: <Icon.Bolt className="c-orange" />, run: done(actions.capture) });
    if (actions.scratch) items.push({ id: 'x-scratch', section: 'More', label: 'Scratch pad', sub: 'big text, save into a meeting', keys: '⌃⌥N', icon: <Icon.Note className="c-orange" />, run: done(actions.scratch) });
    items.push({ id: 'x-notify', section: 'More', label: actions.reminders.on ? 'Turn reminder notifications off' : 'Turn reminder notifications on', icon: <Icon.Bell className="c-red" />, run: done(actions.reminders.toggle) });
    items.push({ id: 'x-notify-test', section: 'More', label: 'Send a test notification', sub: 'to see how reminders look', icon: <Icon.Bell className="c-quiet" />, run: done(actions.reminders.test) });
    items.push({ id: 'x-opening-play', section: 'More', label: 'Play the opening animation', sub: 'as Jot does when it opens', words: 'opening animation boot start launch replay', icon: <Icon.Bolt className="c-quiet" />, run: done(replayOpening) });
    items.push({ id: 'x-opening', section: 'More', label: openingOn() ? 'Turn the opening animation off' : 'Turn the opening animation on', sub: 'when Jot opens', words: 'opening animation boot start launch', icon: <Icon.Bolt className="c-quiet" />, run: done(() => setOpening(!openingOn())) });
    items.push({ id: 'x-focus', section: 'More', label: actions.focusTyping.on ? 'Turn focus while typing off' : 'Turn focus while typing on', sub: 'fades the sidebar and list as you write', words: 'focus fade distraction writing', icon: <Icon.Compose className="c-quiet" />, run: done(actions.focusTyping.toggle) });
    items.push({ id: 'x-side', section: 'More', label: 'Show or hide the sidebar', keys: '⌘\\', icon: <Icon.Sidebar className="c-quiet" />, run: done(actions.toggleSidebar) });
    return items;
  }, [data.notes, data.people, templates, editor]);

  const shown = useMemo(() => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) {
      // Nothing typed: places, the latest few notes and meetings, and ways to start something.
      const recent = all.filter((i) => i.section === 'Notes' || i.section === 'Meetings').slice(0, 6);
      return [...all.filter((i) => i.section === 'Go to'), ...recent, ...all.filter((i) => i.id === 'c-note' || i.id === 'c-recur' || i.section === 'More')];
    }
    const scored = all
      .map((i) => ({ i, s: score(i.label, words) * 3 || score(`${i.label} ${i.sub ?? ''} ${i.words ?? ''}`, words) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 40)
      .map((x) => x.i);
    const text = q.trim();
    const add: Todo = { id: uid(), title: text, done: false, createdAt: Date.now() };
    const extra: Item[] = [
      {
        id: 'c-todo',
        section: 'Create',
        label: `Add to-do “${plainTitle(text) || text}”`,
        icon: <Icon.Todos className="c-blue" />,
        run: done(() => setData((d) => ({ ...d, todos: [...d.todos, add] }))),
      },
      { id: 'x-search', section: 'More', label: `Search everywhere for “${text}”`, icon: <Icon.Search className="c-quiet" />, run: done(() => actions.search(text)) },
    ];
    return [...scored, ...extra];
  }, [q, all]);

  // Shown grouped by section, in a fixed order; arrows move through them in that order.
  // While searching, the section with the best match goes first (things to create, and More, stay last).
  const sections = useMemo(() => {
    if (!q.trim()) return SECTIONS;
    const seen = [...new Set(shown.map((i) => i.section))].filter((s) => s !== 'Create' && s !== 'More');
    return [...seen, 'Create', 'More'];
  }, [shown, q]);
  const ordered = useMemo(() => sections.flatMap((s) => shown.filter((i) => i.section === s)), [shown, sections]);
  useEffect(() => setPick(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector('.pal-item.on')?.scrollIntoView({ block: 'nearest' });
  }, [pick]);

  // On the page itself, above the window's panes (which make their own layers).
  return createPortal(
    <div className="pal-back" onMouseDown={onClose}>
      <div className="pal" role="dialog" aria-label="Go to or do anything" onMouseDown={(e) => e.stopPropagation()}>
        <label className="pal-field">
          <Icon.Search width={17} height={17} />
          <input
            autoFocus
            placeholder="Go to a note, meeting or person, or type to add…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                onClose();
              } else if (e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')) {
                e.preventDefault();
                setPick((p) => Math.min(ordered.length - 1, p + 1));
              } else if (e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')) {
                e.preventDefault();
                setPick((p) => Math.max(0, p - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                ordered[pick]?.run();
              }
            }}
          />
          <kbd className="pal-esc">esc</kbd>
        </label>
        <div className="pal-list" ref={listRef}>
          {sections.map((s) => {
            const items = ordered.filter((i) => i.section === s);
            if (!items.length) return null;
            return (
              <div key={s} className="pal-sec">
                <div className="pal-head">{s}</div>
                {items.map((i) => {
                  const n = ordered.indexOf(i);
                  return (
                    <button key={i.id} type="button" className={n === pick ? 'pal-item on' : 'pal-item'} onMouseMove={() => setPick(n)} onClick={i.run}>
                      <span className="pal-icon">{i.icon}</span>
                      <span className="pal-label">{i.label}</span>
                      {i.sub && <span className="pal-sub">{i.sub}</span>}
                      {i.keys && <kbd className="pal-keys">{i.keys}</kbd>}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
