import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import * as Icon from './icons';
import { NotesView } from './NotesView';
import { PeopleView } from './People';
import { folder } from './folder';
import { importOld, mergeImport } from './importTodos';
import { noteText, tagsOf, type Data } from './store';
import { useOfferUndo } from './Undo';
import { useData, type SyncState } from './useData';
import { TodosView, type TodoScope } from './TodosView';
import { TrashView } from './TrashView';
import { ImageDrop } from './ImageDrop';
import { layout, useLayout, type Fit } from './layout';
import { PaneDivider } from './PaneDivider';

export type View = { kind: 'todos'; scope: TodoScope } | { kind: 'notes'; tag?: string } | { kind: 'people' } | { kind: 'trash' };

export function App() {
  const [data, setData, sync] = useData();
  // Until the folder has been read: just the empty window.
  if (!data) return <div className="window" />;
  return <Workspace data={data} setData={setData} sync={sync} />;
}

/** The places ⌘1–4 go to, in sidebar order. */
const PLACES: View[] = [{ kind: 'todos', scope: { kind: 'all' } }, { kind: 'todos', scope: { kind: 'logbook' } }, { kind: 'notes' }, { kind: 'people' }];

function Workspace({ data, setData, sync }: { data: Data; setData: Dispatch<SetStateAction<Data>>; sync: SyncState }) {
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

  // Holding ⌘ for a moment shows each place's shortcut; ⌘1–4 go to To-Dos, Logbook, Notes, People.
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
      {/* While the sidebar is minimised the window buttons sit in a strip above the panes. */}
      <div className="title-lights" aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <aside className="sidebar">
        <div className="side-top">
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
            <Row v={{ kind: 'todos', scope: { kind: 'all' } }} icon={<Icon.Todos className="c-blue" />} label="To-Dos" count={open.length} badge />
            <Row v={{ kind: 'todos', scope: { kind: 'logbook' } }} icon={<Icon.Logbook className="c-green" />} label="Logbook" />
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
        ) : view.kind === 'todos' ? (
          <TodosView key={JSON.stringify(view.scope)} scope={view.scope} data={data} setData={setData} />
        ) : view.kind === 'trash' ? (
          <TrashView data={data} setData={setData} />
        ) : view.kind === 'people' ? (
          <PeopleView data={data} setData={setData} />
        ) : (
          <NotesView key={view.tag ?? ''} tag={view.tag} data={data} setData={setData} />
        )}
      </main>
      <ImageDrop />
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
