import { useEffect, useLayoutEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { inNotes, TOP } from './folders';
import { flushSync } from 'react-dom';
import * as Icon from './icons';
import { NotesView } from './NotesView';
import { PagesView } from './PagesView';
import { CollectionsNav } from './Collections';
import { PeopleView } from './People';
import { SpaceFooter, useNewSpace } from './Spaces';
import { noteText, setPeopleOrder, shows, spaceLook, todayKey, uid, type Data, type Feature } from './store';
import { HOME, placesIn, viewable } from './places';
import { useOfferUndo } from './Undo';
import { useData, type SyncState } from './useData';
import { TodosView, type TodoScope } from './TodosView';
import { TrashView } from './TrashView';
import { ImageDrop } from './ImageDrop';
import { layout, useLayout, type Fit } from './layout';
import { PaneDivider } from './PaneDivider';
import { Palette, type PaletteActions } from './Palette';
import { DoneView } from './DoneView';
import { ScratchesView, wantedScratch } from './ScratchesView';
import { WhiteboardsView } from './WhiteboardsView';
import { wanted } from './boards';
import { emitTo, listen } from '@tauri-apps/api/event';
import { saveScratch, scratchTargets, type ScratchSave } from './scratchSave';
import { RemindersProvider, useReminders } from './useReminders';
import './spaces.css';
import { useFocusMode } from './focusMode';
import { ModeSwitch, type Mode } from './ModeSwitch';

export type View = { kind: 'todos'; scope: TodoScope } | { kind: 'notes'; tag?: string } | { kind: 'pages'; collection: string } | { kind: 'people' } | { kind: 'trash' } | { kind: 'done' } | { kind: 'boards' } | { kind: 'scratches' };

type Invoke = (cmd: string, args?: Record<string, unknown>) => Promise<unknown>;
/** The Mac app's bridge to Rust, or undefined in a browser. */
const tauriInvoke = (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke;

export function App() {
  const [data, setData, sync] = useData();
  // Until the folder has been read: just the empty window.
  if (!data) return <div className="window" />;
  return <Workspace data={data} setData={setData} sync={sync} />;
}

/** Where you were in each space, so switching back lands there. */
const viewKey = (folderPath: string | null) => `jot.view:${folderPath ?? ''}`;

function Workspace({ data, setData, sync }: { data: Data; setData: Dispatch<SetStateAction<Data>>; sync: SyncState }) {
  // Avatar colours go round in the order people were added (before anything below draws a face).
  useMemo(() => setPeopleOrder(data.people), [data.people]);
  useNewSpace(data, setData, sync.folder);
  const [view, setView] = useState<View>(() => {
    try {
      const v = JSON.parse(localStorage.getItem(viewKey(sync.folder)) ?? 'null') as View | null;
      return v && viewable(v, data) ? v : HOME;
    } catch {
      return HOME;
    }
  });
  useEffect(() => localStorage.setItem(viewKey(sync.folder), JSON.stringify(view)), [view, sync.folder]);
  // Hiding the part of Jot you're looking at (in this space's settings) takes you to To-Dos.
  useEffect(() => {
    if (!viewable(view, data)) setView(HOME);
  }, [view, data]);
  const PLACES = placesIn(data.space);
  const placesRef = useRef(PLACES);
  placesRef.current = PLACES;
  const [query, setQuery] = useState('');
  const searchRef = useRef<HTMLInputElement>(null);
  // On the rail there's no room for a search field, so search opens as a page with its own field (SearchResults).
  const [searchOpen, setSearchOpen] = useState(false);
  const endSearch = () => {
    setQuery('');
    setSearchOpen(false);
  };
  // Only Meetings and People have a list beside what's open; elsewhere the sidebar needn't make room for one.
  // Meetings as a page (a space setting) has no list beside the note either: the note slides over the page.
  const fitted = useLayout(!query && ((view.kind === 'notes' && !data.space?.meetingsPage) || view.kind === 'people'));
  const fitRef = useRef<Fit>(fitted);
  fitRef.current = fitted;
  const startSearch = () => {
    if (!fitRef.current.rail) return searchRef.current?.focus();
    setSearchOpen(true);
    setTimeout(() => document.querySelector<HTMLInputElement>('.search-page-input')?.focus());
  };
  // The sidebar folds or unfolds with ⌘\ — unless the window is too narrow for it, when it stays folded.
  const toggleSidebar = () => {
    if (!fitRef.current.auto) layout.set({ rail: !fitRef.current.rail });
  };

  const [paletteOpen, setPaletteOpen] = useState(false);
  const reminders = useReminders(data, setData);
  const focus = useFocusMode();
  // Going somewhere that needs its view on screen first (a note in Notes, a person in People):
  // switch view, then tell it once it's there.
  const after = (event: string, detail: unknown) => setTimeout(() => window.dispatchEvent(new CustomEvent(event, { detail })));
  // A whiteboard from anywhere (a meeting day's chip, say): Whiteboards, with it open.
  useEffect(() => {
    const onShow = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      wanted.id = id;
      endSearch();
      setView({ kind: 'boards' });
      setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-board', { detail: id })));
    };
    window.addEventListener('jot:show-board', onShow);
    return () => window.removeEventListener('jot:show-board', onShow);
  }, []);
  // A scratch from anywhere (one saved from the pad to Scratches only, say): Scratches, with it open.
  useEffect(() => {
    const onShow = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      wantedScratch.id = id;
      endSearch();
      setView({ kind: 'scratches' });
      setTimeout(() => window.dispatchEvent(new CustomEvent('jot:open-scratch', { detail: id })));
    };
    window.addEventListener('jot:show-scratch', onShow);
    return () => window.removeEventListener('jot:show-scratch', onShow);
  }, []);
  // Where a note lives: its collection in Notes, else Meetings.
  const dataRef = useRef(data);
  dataRef.current = data;
  const placeOf = (id: string): View => {
    const d = dataRef.current;
    const c = d.notes.find((n) => n.id === id)?.collection;
    return c && inNotes(d.collections ?? [], c) ? { kind: 'pages', collection: c } : { kind: 'notes' };
  };
  const openNote = (id: string) => {
    endSearch();
    const place = placeOf(id);
    setView((v) => (JSON.stringify(v) === JSON.stringify(place) ? v : place));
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
      endSearch();
      // A space without Meetings (Personal) keeps notes in its collections: the open one, else the first,
      // else make one.
      if (!shows(dataRef.current.space, 'meetings') && !recurring) {
        const first = dataRef.current.collections?.[0]?.id;
        if (view.kind !== 'pages' && !first) return void window.dispatchEvent(new CustomEvent('jot:new-collection'));
        setView((v) => (v.kind === 'pages' ? v : { kind: 'pages', collection: first! }));
        return after('jot:new-note', false);
      }
      // In a Notes collection a plain new note goes there; a recurring one is always a meeting.
      setView((v) => ((v.kind === 'notes' && !v.tag) || (v.kind === 'pages' && !recurring) ? v : { kind: 'notes' }));
      after('jot:new-note', recurring);
    },
    openPerson: (id) => {
      go({ kind: 'people' });
      after('jot:open-person', id);
    },
    search: (q) => {
      setQuery(q);
      startSearch();
    },
    toggleSidebar,
    capture: tauriInvoke ? () => void tauriInvoke('show_capture') : undefined,
    scratch: tauriInvoke ? () => void tauriInvoke('show_scratch') : undefined,
    reminders: { on: reminders.enabled, toggle: () => reminders.setEnabled(!reminders.enabled), test: reminders.test },
    focusTyping: { on: focus.on, toggle: () => focus.setOn(!focus.on) },
  };

  // Quick capture (⌃⌥J, from any app) sends what was typed here: a to-do, or a note whose first line is its title.
  const offerUndo = useOfferUndo();
  useEffect(() => {
    if (!tauriInvoke) return;
    const off = listen<[string, string]>('jot:capture', ({ payload: [kind, text] }) => {
      const now = Date.now();
      if (kind === 'note') {
        const [first, ...rest] = text.split('\n');
        // Without Meetings (Personal), a captured note goes to the first collection in Notes.
        const d = dataRef.current;
        const home = shows(d.space, 'meetings') ? undefined : d.collections?.[0]?.id;
        const note = { id: uid(), title: first.trim(), body: rest.join('\n').trim(), createdAt: now, updatedAt: now, ...(home ? { collection: home } : {}) };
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

  // The scratch pad (⌃⌥N, its own window) asks where it can save, then hands over its text to save there.
  useEffect(() => {
    if (!tauriInvoke) return;
    const offAsk = listen('jot:scratch-targets-request', () => void emitTo('scratch', 'jot:scratch-targets', scratchTargets(dataRef.current)));
    const offSave = listen<ScratchSave>('jot:scratch-save', ({ payload }) => {
      const done = saveScratch(dataRef.current, payload);
      if (!done) return void emitTo('scratch', 'jot:scratch-saved', ['Couldn’t find that meeting — nothing saved', false]);
      setData(() => done.data);
      const { before, noteId, scratchId, boardId } = done;
      offerUndo(done.said, () =>
        setData((d) => ({
          ...d,
          notes: before ? d.notes.map((n) => (n.id === noteId ? before : n)) : d.notes.filter((n) => n.id !== noteId),
          scratches: (d.scratches ?? []).filter((s) => s.id !== scratchId),
          boards: (d.boards ?? []).filter((b) => b.id !== boardId),
        })),
      );
      void emitTo('scratch', 'jot:scratch-saved', [done.said, true]);
      // Show where it went: the meeting open, with the new attachment in view.
      if (noteId) openRef.current(noteId);
      else if (scratchId) window.dispatchEvent(new CustomEvent('jot:show-scratch', { detail: scratchId }));
      else window.dispatchEvent(new CustomEvent('jot:show-board', { detail: boardId }));
      setTimeout(() => {
        const el = document.querySelector(scratchId ? `[data-scratch="${scratchId}"]` : `[data-board="${boardId}"]`);
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el?.classList.add('scratch-landed');
        setTimeout(() => el?.classList.remove('scratch-landed'), 1800);
      }, 250);
    });
    return () => {
      void offAsk.then((f) => f());
      void offSave.then((f) => f());
    };
  }, [setData, offerUndo]);

  // "Comes up in" on the People page opens a note: go to where it lives first, then open it there.
  const openRef = useRef(openNote);
  openRef.current = openNote;
  useEffect(() => {
    const onGoto = (e: Event) => openRef.current((e as CustomEvent<string>).detail);
    // A note just moved: to a collection in Notes, or (no collection) back to Meetings.
    const onMoved = (e: Event) => {
      const { collection, id } = (e as CustomEvent<{ collection?: string; id: string }>).detail;
      // Rendered now (this runs from a timer, so it would otherwise wait) so the new view is listening for open-note.
      flushSync(() => {
        endSearch();
        setView(collection ? { kind: 'pages', collection } : { kind: 'notes' });
      });
      window.dispatchEvent(new CustomEvent('jot:open-note', { detail: id }));
    };
    window.addEventListener('jot:goto-note', onGoto);
    window.addEventListener('jot:goto-page', onMoved);
    return () => {
      window.removeEventListener('jot:goto-note', onGoto);
      window.removeEventListener('jot:goto-page', onMoved);
    };
  }, []);
  // "Show in To-Dos" from a meeting's action line: To-Dos, scrolled to it, with a brief highlight.
  useEffect(() => {
    const onShow = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      setView({ kind: 'todos', scope: { kind: 'all' } });
      setTimeout(() => {
        const row = document.querySelector(`[data-todo="${id}"]`);
        if (!row) return;
        row.scrollIntoView({ block: 'center' });
        row.classList.add('flash');
        setTimeout(() => row.classList.remove('flash'), 1600);
      }, 60);
    };
    window.addEventListener('jot:show-todo', onShow);
    return () => window.removeEventListener('jot:show-todo', onShow);
  }, []);

  // Holding ⌘ for a moment shows each place's shortcut; ⌘1–4 go to To-Dos, Meetings, What I Did, People.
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
        startSearch();
      }
      // ⌥⌘1 and ⌥⌘2 switch to Desk and Library (by key position: ⌥ changes the character typed).
      if (e.metaKey && e.altKey && !e.ctrlKey && !e.shiftKey && (e.code === 'Digit1' || e.code === 'Digit2')) {
        e.preventDefault();
        switchRef.current(e.code === 'Digit1' ? 'desk' : 'library');
        return;
      }
      // ⌘1–5 go to places; ⌃1–9 switch spaces (Spaces.tsx).
      const n = placesRef.current.findIndex((_, i) => e.key === String(i + 1));
      if (e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && n >= 0) {
        e.preventDefault();
        setView(placesRef.current[n]);
        endSearch();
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

  const go = (v: View) => {
    setView(v);
    endSearch();
  };
  const is = (v: View) => JSON.stringify(v) === JSON.stringify(view);

  // Desk or Library (ModeSwitch.tsx): the sidebar shows one. It follows what's open, so a note in a folder is the
  // Library wherever you opened it from. Each side remembers where you were, so switching back lands there.
  const mode: Mode = view.kind === 'pages' ? 'library' : 'desk';
  // The sidebar takes this mode's width before the frame is drawn, so switching never shows the other width.
  useLayoutEffect(() => layout.setMode(mode), [mode]);
  const lastIn = useRef<{ desk: View; library: View | null }>({ desk: HOME, library: null });
  useEffect(() => {
    if (view.kind === 'pages') lastIn.current.library = view;
    else lastIn.current.desk = view;
  }, [view]);
  const switchTo = (m: Mode) => {
    if (m === mode) return;
    if (m === 'desk') return go(viewable(lastIn.current.desk, data) ? lastIn.current.desk : HOME);
    const was = lastIn.current.library;
    const top = (data.collections ?? []).find((c) => !c.parent);
    go(was && viewable(was, data) ? was : { kind: 'pages', collection: top?.id ?? TOP });
  };
  // The keyboard handler is set up once, so it reaches the latest switchTo through this.
  const switchRef = useRef(switchTo);
  switchRef.current = switchTo;


  const meetingCount = data.notes.filter((n) => !inNotes(data.collections ?? [], n.collection)).length;
  // A place turned back on in the space's settings slides in, so you can see where it went.
  const hidden = data.space?.hide ?? [];
  const wasHidden = useRef(hidden);
  const [fresh, setFresh] = useState<Feature[]>([]);
  useEffect(() => {
    const back = wasHidden.current.filter((f) => !hidden.includes(f));
    wasHidden.current = hidden;
    if (!back.length) return;
    setFresh(back);
    const t = setTimeout(() => setFresh([]), 400);
    return () => clearTimeout(t);
  }, [hidden.join()]); // eslint-disable-line react-hooks/exhaustive-deps

  const Row = ({ v, icon, label, count, badge, feature }: { v: View; icon: ReactNode; label: string; count?: number; badge?: boolean; feature?: Feature }) => {
    const key = PLACES.findIndex((p) => JSON.stringify(p) === JSON.stringify(v)) + 1;
    const tip = `${label}${fitted.rail && count ? ` · ${count}` : ''}${key ? `  ⌘${key}` : ''}`;
    return (
      <button type="button" className={`nav${is(v) && !query ? ' on' : ''}${feature && fresh.includes(feature) ? ' nav-in' : ''}`} title={fitted.rail || key ? tip : undefined} onClick={() => go(v)}>
        <span className="nav-icon">{icon}</span>
        <span className="nav-label">{label}</span>
        {showKeys && key ? <kbd className="nav-key">⌘{key}</kbd> : !!count && <span className="nav-count">{count}</span>}
        {badge && !!count && <span className="nav-badge">{count}</span>}
      </button>
    );
  };

  const sp = data.space;
  const tint = sp?.color ? spaceLook(sp, sync.folder).color : undefined;
  return (
    <RemindersProvider value={reminders}>
      <div
        className={`window${fitted.rail ? ' rail' : ''}${tint ? ' tinted' : ''}${focus.focusing ? ' focusing' : ''}`}
        style={{ ['--side-w' as string]: `${fitted.side}px`, ['--list-w' as string]: `${fitted.cap}px`, ...(tint ? { ['--space' as string]: tint } : {}) }}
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
          {/* The dev build says so, so it's never mistaken for the installed Jot. */}
          {import.meta.env.DEV && (
            <span className="dev-badge" title="Jot Dev: built from source with npm run dev:app">
              DEV
            </span>
          )}
        </div>
        <aside className="sidebar">
          <ModeSwitch mode={mode} onChange={switchTo} due={dueToday} rail={fitted.rail} />
          <label
            className={`search${query || searchOpen ? ' has-query' : ''}`}
            title={fitted.rail ? 'Search  ⌘F' : undefined}
            onClick={(e) => {
              if (!fitted.rail) return;
              e.preventDefault();
              startSearch();
            }}
          >
            <Icon.Search width={14} height={14} />
            <input
              ref={searchRef}
              tabIndex={fitted.rail ? -1 : undefined}
              placeholder="Search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && endSearch()}
            />
            {!query && <kbd className="search-key">⌘F</kbd>}
          </label>

          <nav className="nav-scroll">
            {mode === 'desk' ? (
              <>
                {/* Most used first. Tags aren't listed here: a note's #tag still opens the notes with it. */}
                <div className="group">
                  <Row v={{ kind: 'todos', scope: { kind: 'all' } }} icon={<Icon.Todos className="c-blue" />} label="To-Dos" count={open.length} badge />
                  {shows(sp, 'meetings') && <Row v={{ kind: 'notes' }} icon={<Icon.Meetings className="c-indigo" />} label="Meetings" feature="meetings" count={meetingCount} />}
                  {shows(sp, 'done') && <Row v={{ kind: 'done' }} icon={<Icon.Clock className="c-indigo" />} label="What I Did" feature="done" />}
                  {shows(sp, 'people') && <Row v={{ kind: 'people' }} icon={<Icon.People className="c-purple" />} label="People" feature="people" count={data.people.length} />}
                  <Row v={{ kind: 'scratches' }} icon={<Icon.Note className="c-orange" />} label="Scratches" count={data.scratches?.length} />
                  <Row v={{ kind: 'boards' }} icon={<Icon.Whiteboard className="c-orange" />} label="Whiteboards" count={data.boards?.length} />
                </div>
                {shows(sp, 'logbook') && (
                  <div className="group">
                    <Row v={{ kind: 'todos', scope: { kind: 'logbook' } }} icon={<Icon.Logbook className="c-green" />} label="Logbook" feature="logbook" />
                  </div>
                )}
              </>
            ) : (
              <CollectionsNav data={data} setData={setData} current={view.kind === 'pages' && !query ? view.collection : null} onOpen={(c) => go({ kind: 'pages', collection: c })} onOpenNote={openNote} onGone={() => go(shows(sp, 'meetings') ? { kind: 'notes' } : HOME)} rail={fitted.rail} />
            )}
          </nav>
          {/* Trash keeps to the foot of the sidebar, under a rule, whatever's open above. */}
          <div className="sidebar-trash">
            <Row v={{ kind: 'trash' }} icon={<Icon.Trash className="c-quiet" />} label="Trash" count={data.trash.length} />
          </div>
          <SpaceFooter data={data} setData={setData} sync={sync} />
        </aside>
        <PaneDivider kind="side" />

        <main className="content">
          {query || searchOpen ? (
            <SearchResults query={query} data={data} setData={setData} onOpenNote={openNote} field={searchOpen ? { onChange: setQuery, onClose: endSearch } : undefined} />
          ) : view.kind === 'todos' ? (
            <TodosView key={JSON.stringify(view.scope)} scope={view.scope} data={data} setData={setData} />
          ) : view.kind === 'trash' ? (
            <TrashView data={data} setData={setData} />
          ) : view.kind === 'people' ? (
            <PeopleView data={data} setData={setData} />
          ) : view.kind === 'pages' ? (
            <PagesView key={view.collection} collection={view.collection} data={data} setData={setData} onOpenFolder={(c) => go({ kind: 'pages', collection: c })} />
          ) : view.kind === 'boards' ? (
            <WhiteboardsView data={data} setData={setData} openNote={openNote} />
          ) : view.kind === 'scratches' ? (
            <ScratchesView data={data} setData={setData} openNote={openNote} />
          ) : view.kind === 'done' ? (
            <DoneView data={data} openNote={openNote} />
          ) : (
            <NotesView key={view.tag ?? ''} tag={view.tag} data={data} setData={setData} />
          )}
        </main>
        <ImageDrop />
        {paletteOpen && <Palette data={data} setData={setData} onClose={() => setPaletteOpen(false)} actions={actions} />}
      </div>
    </RemindersProvider>
  );
}

/** What matches the search. Opened from the rail it has its own field in place of the title, as the rail has none. */
function SearchResults({ query, data, setData, onOpenNote, field }: { query: string; data: Data; setData: Dispatch<SetStateAction<Data>>; onOpenNote: (id: string) => void; field?: { onChange: (q: string) => void; onClose: () => void } }) {
  const q = query.trim().toLowerCase();
  const notes = q ? data.notes.filter((n) => noteText(n).toLowerCase().includes(q)) : [];
  const hasTodos = !!q && data.todos.some((t) => t.title.toLowerCase().includes(q));
  return (
    <div className="page">
      <header className="page-head">
        <span className="page-icon c-quiet">
          <Icon.Search width={26} height={26} />
        </span>
        {field ? (
          <input
            className="search-page-input"
            autoFocus
            placeholder="Search to-dos and notes"
            value={query}
            onChange={(e) => field.onChange(e.target.value)}
            // Esc clears what you typed, then closes the page.
            onKeyDown={(e) => e.key === 'Escape' && (query ? field.onChange('') : field.onClose())}
          />
        ) : (
          <h1>“{query}”</h1>
        )}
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
      {q && !hasTodos && !notes.length && <p className="empty">No results</p>}
    </div>
  );
}
