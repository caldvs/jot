import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import * as Icon from './icons';
import { NotesView } from './NotesView';
import { noteText, tagsOf, useData } from './store';
import { TodosView, type TodoScope } from './TodosView';
import { TrashView } from './TrashView';

export type View = { kind: 'todos'; scope: TodoScope } | { kind: 'notes'; tag?: string } | { kind: 'trash' };

export function App() {
  const [data, setData] = useData();
  const [view, setView] = useState<View>({ kind: 'todos', scope: { kind: 'all' } });
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
  };
  const is = (v: View) => JSON.stringify(v) === JSON.stringify(view);


  const Row = ({ v, icon, label, count }: { v: View; icon: ReactNode; label: string; count?: number }) => (
    <button type="button" className={is(v) && !query ? 'nav on' : 'nav'} onClick={() => go(v)}>
      <span className="nav-icon">{icon}</span>
      <span className="nav-label">{label}</span>
      {!!count && <span className="nav-count">{count}</span>}
    </button>
  );

  return (
    <div className="window" data-tauri-drag-region>
      <aside className="sidebar">
        <div className="lights" aria-hidden="true" data-tauri-drag-region>
          <i />
          <i />
          <i />
        </div>
        <label className="search">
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
            <Row v={{ kind: 'todos', scope: { kind: 'all' } }} icon={<Icon.Todos className="c-blue" />} label="To-Dos" count={open.length} />
            <Row v={{ kind: 'todos', scope: { kind: 'logbook' } }} icon={<Icon.Logbook className="c-green" />} label="Logbook" />
          </div>
          <div className="group">
            <Row v={{ kind: 'notes' }} icon={<Icon.Note className="c-orange" />} label="Notes" count={data.notes.length} />
            {tags.map(([t, n]) => (
              <Row key={t} v={{ kind: 'notes', tag: t }} icon={<Icon.Hash className="c-quiet" width={15} height={15} />} label={t} count={n} />
            ))}
          </div>
          <div className="group">
            <Row v={{ kind: 'trash' }} icon={<Icon.Trash className="c-quiet" />} label="Trash" count={data.trash.length} />
          </div>
        </nav>
      </aside>

      <main className="content">
        {query ? (
          <SearchResults query={query} data={data} setData={setData} onOpenNote={(id) => { setQuery(''); setView({ kind: 'notes' }); setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-note', { detail: id }))); }} />
        ) : view.kind === 'todos' ? (
          <TodosView key={JSON.stringify(view.scope)} scope={view.scope} data={data} setData={setData} />
        ) : view.kind === 'trash' ? (
          <TrashView data={data} setData={setData} />
        ) : (
          <NotesView key={view.tag ?? ''} tag={view.tag} data={data} setData={setData} />
        )}
      </main>
    </div>
  );
}

function SearchResults({ query, data, setData, onOpenNote }: { query: string; data: ReturnType<typeof useData>[0]; setData: ReturnType<typeof useData>[1]; onOpenNote: (id: string) => void }) {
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
