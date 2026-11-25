import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import * as Icon from './icons';
import { NotesView } from './NotesView';
import { PeopleView } from './People';
import { folder } from './folder';
import { importOld, mergeImport } from './importTodos';
import { noteText, setPeopleOrder, tagsOf, todayKey, uid, type Data } from './store';
import { useOfferUndo } from './Undo';
import { useData, type SyncState } from './useData';
import { TodosView, type TodoScope } from './TodosView';
import { TrashView } from './TrashView';
import { ImageDrop } from './ImageDrop';
import { layout, useLayout, type Fit } from './layout';
import { PaneDivider } from './PaneDivider';
import { Palette, type PaletteActions } from './Palette';
import { TodayView } from './TodayView';
import { DoneView } from './DoneView';
import { TemplatesView } from './TemplatesView';
import { useTemplates } from './templates';
import { listen } from '@tauri-apps/api/event';

export type View = { kind: 'today' } | { kind: 'todos'; scope: TodoScope } | { kind: 'notes'; tag?: string } | { kind: 'people' } | { kind: 'templates' } | { kind: 'trash' } | { kind: 'done' };

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
/** The Mac app's bridge to Rust, or undefined in a browser. */
const tauriInvoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;

export function App() {
  const [data, setData, sync] = useData();
  // Until the folder has been read: just the empty window.
  if (!data) return <div className="window" />;
  return <Workspace data={data} setData={setData} sync={sync} />;
}

/** The places ⌘1–5 go to: Today, To-Dos, Notes, People, then Logbook. */
const PLACES: View[] = [{ kind: 'today' }, { kind: 'todos', scope: { kind: 'all' } }, { kind: 'notes' }, { kind: 'people' }, { kind: 'todos', scope: { kind: 'logbook' } }];

function Workspace({ data, setData, sync }: { data: Data; setData: Dispatch<SetStateAction<Data>>; sync: SyncState }) {
  // Avatar colours go round in the order people were added (before anything below draws a face).
  useMemo(() => setPeopleOrder(data.people), [data.people]);
  const [view, setView] = useState<View>({ kind: 'todos', scope: { kind: 'all' } });
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  const fitted = useLayout();
  const fitRef = useRef<Fit>(fitted);
  fitRef.current = fitted;
  // The sidebar folds or unfolds with ⌘\ — unless the window is too narrow for it, when it stays folded.
  const toggleSidebar = () => {
    if (!fitRef.current.auto) layout.set({ rail: !fitRef.current.rail });
  };
  const [tagsOpen, setTagsOpen] = useState(false);
  const tagsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tagsOpen) return;
    const close = (e: MouseEvent) => !tagsRef.current?.contains(e.target as Node) && setTagsOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [tagsOpen]);
  useEffect(() => {
    if (!fitted.rail) setTagsOpen(false);
  }, [fitted.rail]);

  const [paletteOpen, setPaletteOpen] = useState(false);
  // Going somewhere that needs its view on screen first (a note in Notes, a person in People):
  // switch view, then tell it once it's there.
  const after = (event: string, detail: unknown) => setTimeout(() => window.dispatchEvent(new CustomEvent(event, { detail })));
  // From a template menu anywhere: "Edit templates…" (detail: the template to show, if any).
  useEffect(() => {
    const onManage = (e: Event) => {
      setQuery('');
      setView({ kind: 'templates' });
      const id = (e as CustomEvent<string | undefined>).detail;
      if (id) setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-template', { detail: id })));
    };
    window.addEventListener('jot:manage-templates', onManage);
    return () => window.removeEventListener('jot:manage-templates', onManage);
  }, []);
  const openNote = (id: string) => {
    setQuery('');
    setView((v) => (v.kind === 'notes' && !v.tag ? v : { kind: 'notes' }));
    after('jot:open-note', id);
  };
  const newEntry = (id: string) => {
    openNote(id);
    setTimeout(() => after('jot:new-entry', id));
  };
  const actions: PaletteActions = {
    go: (v) => go(v),
    openNote,
    newEntry,
    newNote: (recurring) => {
      setQuery('');
      setView((v) => (v.kind === 'notes' && !v.tag ? v : { kind: 'notes' }));
      after('jot:new-note', recurring);
    },
    openPerson: (id) => {
      go({ kind: 'people' });
      after('jot:open-person', id);
    },
    search: (q) => {
      setQuery(q);
      searchRef.current?.focus();
    },
    toggleSidebar,
    capture: tauriInvoke ? () => void tauriInvoke('show_capture') : undefined,
  };

  // Quick capture (⌃⌥J, from any app) sends what was typed here: a to-do, or a note whose first line is its title.
  const offerUndo = useOfferUndo();
  useEffect(() => {
    if (!tauriInvoke) return;
    const off = listen<[string, string]>('jot:capture', ({ payload: [kind, text] }) => {
      const now = Date.now();
      if (kind === 'note') {
        const [first, ...rest] = text.split('\n');
        const note = { id: uid(), title: first.trim(), body: rest.join('\n').trim(), createdAt: now, updatedAt: now };
        setData((d) => ({ ...d, notes: [...d.notes, note] }));
        offerUndo(`Added the note “${note.title}”`, () => setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== note.id) })));
      } else {
        const todo = { id: uid(), title: text.replace(/\s+/g, ' ').trim(), done: false, createdAt: now };
        setData((d) => ({ ...d, todos: [...d.todos, todo] }));
        offerUndo(`Added the to-do “${todo.title}”`, () => setData((d) => ({ ...d, todos: d.todos.filter((t) => t.id !== todo.id) })));
      }
    });
    return () => void off.then((f) => f());
  }, [setData, offerUndo]);

  // "Comes up in" on the People page opens a note: go to Notes first, then open it there.
  useEffect(() => {
    const onGoto = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setView((v) => (v.kind === 'notes' ? v : { kind: 'notes' }));
      setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-note', { detail: id })));
    };
    window.addEventListener('jot:goto-note', onGoto);
    return () => window.removeEventListener('jot:goto-note', onGoto);
  }, []);

  // Holding ⌘ for a moment shows each place's shortcut; ⌘1–5 go to Today, To-Dos, Notes, People, Logbook.
  const [showKeys, setShowKeys] = useState(false);
  useEffect(() => {
    let hold = 0;
    const off = () => {
      window.clearTimeout(hold);
      setShowKeys(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Meta') {
        if (!e.repeat) hold = window.setTimeout(() => setShowKeys(true), 300);
        return;
      }
      off();
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      }
      // ⌘K (or ⌘P) opens the palette. In a note, ⌘K with text selected makes a link instead (the editor takes it first).
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.key.toLowerCase() === 'k' || e.key.toLowerCase() === 'p') && !e.defaultPrevented) {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      const n = PLACES.findIndex((_, i) => e.key === String(i + 1));
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && n >= 0) {
        e.preventDefault();
        setView(PLACES[n]);
        setQuery('');
      }
    };
    const onUp = (e: KeyboardEvent) => e.key === 'Meta' && off();
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', off);
    return () => {
      off();
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', off);
    };
  }, []);

  const open = data.todos.filter((t) => !t.done);
  const today = todayKey();
  const dueToday = open.filter((t) => t.due && t.due <= today).length;
  const tags = useMemo(() => {
    const m = new Map<string, number>();
    data.notes.forEach((n) => tagsOf(n).forEach((t) => m.set(t, (m.get(t) ?? 0) + 1)));
    return [...m].sort((a, b) => a[0].localeCompare(b[0]));
  }, [data.notes]);

  const go = (v: View) => {
    setView(v);
    setQuery('');
    setTagsOpen(false);
  };
  const is = (v: View) => JSON.stringify(v) === JSON.stringify(view);


  const templateCount = useTemplates().length;
  const Row = ({ v, icon, label, count, badge, tag }: { v: View; icon: ReactNode; label: string; count?: number; badge?: boolean; tag?: boolean }) => {
    const key = PLACES.findIndex((p) => JSON.stringify(p) === JSON.stringify(v)) + 1;
    const tip = `${label}${fitted.rail && count ? ` · ${count}` : ''}${key ? `  ⌘${key}` : ''}`;
    return (
      <button type="button" className={`nav${tag ? ' nav-tag' : ''}${is(v) && !query ? ' on' : ''}`} title={fitted.rail || key ? tip : undefined} onClick={() => go(v)}>
        <span className="nav-icon">{icon}</span>
        <span className="nav-label">{label}</span>
        {showKeys && key ? <kbd className="nav-key">⌘{key}</kbd> : !!count && <span className="nav-count">{count}</span>}
        {badge && !!count && <span className="nav-badge">{count}</span>}
      </button>
    );
  };
  const tagRows = tags.map(([t, n]) => <Row key={t} tag v={{ kind: 'notes', tag: t }} icon={<Icon.Hash className="c-quiet" width={15} height={15} />} label={t} count={n} />);

  return (
    <div
      className={`window${fitted.rail ? ' rail' : ''}`}
      style={{ ['--side-w' as string]: `${fitted.side}px`, ['--list-w' as string]: `${fitted.list}px` }}
    >
      {/* The window's title bar, always there: macOS's buttons on the left (drawn here only in a browser), then the sidebar button. */}
      <div className="titlebar">
        <div className="lights" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
        <button
          type="button"
          className="icon-btn side-toggle"
          disabled={fitted.auto}
          title={fitted.auto ? 'Widen the window to show the sidebar' : fitted.rail ? 'Show sidebar  ⌘\\' : 'Minimise sidebar  ⌘\\'}
          onClick={toggleSidebar}
        >
          <Icon.Sidebar width={17} height={17} />
        </button>
      </div>
      <aside className="sidebar">
        <label className={`search${query ? ' has-query' : ''}`} title={fitted.rail ? 'Search  ⌘F' : undefined}>
          <Icon.Search width={14} height={14} />
          <input
            ref={searchRef}
            placeholder="Search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          />
        </label>

        <nav className="nav-scroll">
          <div className="group">
            <Row v={{ kind: 'today' }} icon={<Icon.Calendar className="c-red" />} label="Today" count={dueToday} badge />
            <Row v={{ kind: 'todos', scope: { kind: 'all' } }} icon={<Icon.Todos className="c-blue" />} label="To-Dos" count={open.length} badge />
            <Row v={{ kind: 'todos', scope: { kind: 'logbook' } }} icon={<Icon.Logbook className="c-green" />} label="Logbook" />
            <Row v={{ kind: 'done' }} icon={<Icon.Clock className="c-indigo" />} label="What I Did" />
          </div>
          <div className="group">
            <Row v={{ kind: 'notes' }} icon={<Icon.Note className="c-orange" />} label="Notes" count={data.notes.length} />
            {tagRows}
            {tags.length > 0 && (
              <div className="tags-menu" ref={tagsRef}>
                <button
                  type="button"
                  className={`nav tags-btn${view.kind === 'notes' && view.tag && !query ? ' on' : ''}`}
                  title="Tags"
                  aria-expanded={tagsOpen}
                  onClick={() => setTagsOpen((o) => !o)}
                >
                  <span className="nav-icon">
                    <Icon.Hash className="c-quiet" width={16} height={16} />
                  </span>
                </button>
                {tagsOpen && (
                  <div className="tags-pop" role="menu">
                    <div className="tags-pop-head">Tags</div>
                    {tagRows}
                  </div>
                )}
              </div>
            )}
          </div>
          <div className="group">
            <Row v={{ kind: 'people' }} icon={<Icon.People className="c-purple" />} label="People" count={data.people.length} />
            <Row v={{ kind: 'templates' }} icon={<Icon.Template className="c-quiet" />} label="Templates" count={templateCount} />
          </div>
          <div className="group">
            <Row v={{ kind: 'trash' }} icon={<Icon.Trash className="c-quiet" />} label="Trash" count={data.trash.length} />
          </div>
        </nav>
        <FolderFooter data={data} setData={setData} sync={sync} />
      </aside>
      <PaneDivider kind="side" />

      <main className="content">
        {query ? (
          <SearchResults query={query} data={data} setData={setData} onOpenNote={(id) => { setQuery(''); setView({ kind: 'notes' }); setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-note', { detail: id }))); }} />
        ) : view.kind === 'today' ? (
          <TodayView data={data} setData={setData} openNote={openNote} newEntry={newEntry} goLogbook={() => go({ kind: 'todos', scope: { kind: 'logbook' } })} />
        ) : view.kind === 'todos' ? (
          <TodosView key={JSON.stringify(view.scope)} scope={view.scope} data={data} setData={setData} />
        ) : view.kind === 'trash' ? (
          <TrashView data={data} setData={setData} />
        ) : view.kind === 'people' ? (
          <PeopleView data={data} setData={setData} />
        ) : view.kind === 'templates' ? (
          <TemplatesView data={data} setData={setData} />
        ) : view.kind === 'done' ? (
          <DoneView data={data} openNote={openNote} />
        ) : (
          <NotesView key={view.tag ?? ''} tag={view.tag} data={data} setData={setData} />
        )}
      </main>
      <ImageDrop />
      {paletteOpen && <Palette data={data} setData={setData} onClose={() => setPaletteOpen(false)} actions={actions} />}
    </div>
  );
}

function SearchResults({ query, data, setData, onOpenNote }: { query: string; data: Data; setData: Dispatch<SetStateAction<Data>>; onOpenNote: (id: string) => void }) {
  const q = query.toLowerCase();
  const notes = data.notes.filter((n) => noteText(n).toLowerCase().includes(q));
  const hasTodos = data.todos.some((t) => t.title.toLowerCase().includes(q));
  return (
    <div className="page">
      <header className="page-head">
        <span className="page-icon c-quiet">
          <Icon.Search width={26} height={26} />
        </span>
        <h1>“{query}”</h1>
      </header>
      {hasTodos && <TodosView scope={{ kind: 'search', query }} data={data} setData={setData} embedded />}
      {notes.length > 0 && (
        <section className="section">
          <h2 className="section-head">Notes</h2>
          {notes.map((n) => (
            <button key={n.id} type="button" className="result-note" onClick={() => onOpenNote(n.id)}>
              <Icon.Note className="c-orange" width={16} height={16} />
              <span>{n.title || 'Untitled'}</span>
            </button>
          ))}
        </section>
      )}
      {!hasTodos && !notes.length && <p className="empty">No results</p>}
    </div>
  );
}

/** Bottom of the sidebar: where the files are, saving trouble, and bringing in the old Todos app's notes. */
function FolderFooter({ data, setData, sync }: { data: Data; setData: Dispatch<SetStateAction<Data>>; sync: SyncState }) {
  const offerUndo = useOfferUndo();
  const [old, setOld] = useState<{ path: string; files: { path: string; text: string }[] } | null>(null);
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    if (!folder || data.importedFrom) return;
    folder
      .oldTodos()
      .then((r) => r && r[1].length > 0 && setOld({ path: r[0], files: r[1].map(([path, text]) => ({ path, text })) }))
      .catch(() => {});
  }, [data.importedFrom]);
  if (!folder) return null;

  const found = old && importOld(old.files, data.people);
  const run = () => {
    if (!old || !found) return;
    const before = data;
    const result = mergeImport(data, found, old.path);
    // Images first, so the notes that show them find them there.
    folder!.copyIn(old.path, found.images).catch(() => {});
    setData(result.data);
    setAsking(false);
    offerUndo(`Imported ${result.notes} notes and ${result.todos} to-dos from Todos`, () => setData(before));
  };
  const name = sync.folder?.split('/').pop() ?? 'Jot';

  return (
    <div className="sidebar-foot">
      {found && !data.importedFrom && (
        <div className="import-card">
          {asking ? (
            <>
              <p>
                Copy {found.notes.length} notes, {found.todos.length} to-dos and {found.people.length} people from <b>{old!.path.split('/').pop()}</b> into Jot? That folder isn’t changed.
              </p>
              <div className="import-actions">
                <button type="button" className="text-btn" onClick={() => setAsking(false)}>
                  Not now
                </button>
                <button type="button" className="btn" onClick={run}>
                  Import
                </button>
              </div>
            </>
          ) : (
            <button type="button" className="import-open" onClick={() => setAsking(true)}>
              <Icon.Note width={14} height={14} className="c-orange" /> Import from Todos…
            </button>
          )}
        </div>
      )}
      {sync.error && (
        <p className="save-error" title={sync.error}>
          Not saved: {sync.error}
        </p>
      )}
      <button type="button" className="folder-btn" title={`${sync.folder ?? ''}\nClick to show in Finder`} onClick={() => folder!.reveal()}>
        <Icon.Folder width={14} height={14} />
        <span>{name}</span>
      </button>
    </div>
  );
}
