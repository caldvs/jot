/**
 * Jot on the phone (see plans/web-app-spec.md, mockups/phone.html): Today, To-dos, Notes and Meetings as
 * tabs; notes open full screen to read; to-dos tick off, and a sheet sets their date; + adds a to-do or a note.
 * The data is the same Data as the Mac app's, through the same useData, from the phone's copy of the space.
 */
import { useEffect, useMemo, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { useData } from '../useData';
import { nextMeeting } from '../TodayView';
import { addDays, dayKey, dayLabel, parseDay, plainTitle, priorityOf, setPeopleOrder, shows, spaceLook, todayKey, todoTags, trashTodo, uid, type Data, type Note, type Todo } from '../store';
import { readSpace } from '../format';
import { cloudFolder, currentSpace, switchSpace } from '../cloud/phone';
import { appKey, listSpaces, setAppKey, signedIn, signIn } from '../cloud/dropbox';
import type { SyncStatus } from '../cloud/replica';
import { markdownHtml } from './markdown';

type Tab = 'today' | 'todos' | 'notes' | 'meetings';
type SetData = Dispatch<SetStateAction<Data>>;

/** Pictures are filled in once Dropbox gives a link for each (see NotePage). */
const imageSrc = (path: string) => `#jot-image:${encodeURIComponent(path)}`;

export function Mobile() {
  const [connected] = useState(signedIn);
  const [state, setState] = useState<'checking' | 'empty' | 'ready'>('checking');
  useEffect(() => {
    if (!connected) return;
    // The space has to be in Dropbox (moved there from the Mac) before the phone writes anything to it.
    void cloudFolder()
      .read()
      .then((files) => setState(files.length ? 'ready' : 'empty'));
  }, [connected]);
  if (!connected) return <Connect />;
  if (state === 'checking') return <div className="m-app m-loading">Opening Jot…</div>;
  if (state === 'empty') return <EmptySpace retry={() => location.reload()} />;
  return <Loaded />;
}

function Loaded() {
  const [data, setData] = useData();
  if (!data) return <div className="m-app m-loading">Opening Jot…</div>;
  return <Phone data={data} setData={setData} />;
}

function Connect() {
  const [key, setKey] = useState(appKey);
  const [problem, setProblem] = useState<string | null>(null);
  const needKey = !appKey();
  return (
    <div className="m-app m-center">
      <img className="m-logo" src="/icon-192.png" alt="" />
      <h1>Jot</h1>
      <p>Your notes and to-dos, from the Jot folder in your Dropbox.</p>
      {needKey && (
        <input className="m-field m-key" placeholder="Dropbox app key" value={key} onChange={(e) => setKey(e.target.value)} autoCapitalize="off" autoCorrect="off" spellCheck={false} />
      )}
      {problem && <p className="m-problem">{problem}</p>}
      <button
        className="m-add"
        disabled={!key.trim()}
        onClick={() => {
          if (needKey) setAppKey(key);
          signIn().catch((e) => setProblem(String(e instanceof Error ? e.message : e)));
        }}
      >
        Connect Dropbox
      </button>
      <p className="m-small">Jot can only see its own folder, Apps/Jot. Disconnect any time in Dropbox's settings, under Connected apps.</p>
    </div>
  );
}

function EmptySpace({ retry }: { retry: () => void }) {
  const s = cloudFolder().status();
  const offline = s.state === 'offline' || s.state === 'error';
  return (
    <div className="m-app m-center">
      <h1>{offline ? 'No connection' : `No ${currentSpace()} yet`}</h1>
      <p>
        {offline
          ? "Jot couldn't reach Dropbox, and there's no copy on this phone yet."
          : `There's no ${currentSpace()} folder with notes in Dropbox/Apps/Jot. On the Mac, move the space's folder there (Spaces → add a space → a new folder in Dropbox/Apps/Jot → bring my notes).`}
      </p>
      <button className="m-add" onClick={retry}>
        Try again
      </button>
      <SpaceList />
    </div>
  );
}

function useSyncStatus(): SyncStatus {
  const replica = cloudFolder();
  const [s, setS] = useState(replica.status());
  useEffect(() => replica.onStatus(setS), [replica]);
  return s;
}

function Phone({ data, setData }: { data: Data; setData: SetData }) {
  useMemo(() => setPeopleOrder(data.people), [data.people]);
  const [tab, setTab] = useState<Tab>('today');
  const [open, setOpen] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [capture, setCapture] = useState(false);
  const [spaces, setSpaces] = useState(false);
  const meetings = shows(data.space, 'meetings');
  const space = spaceLook(data.space, currentSpace());
  const note = open ? data.notes.find((n) => n.id === open) : undefined;
  const todo = sheet ? data.todos.find((t) => t.id === sheet) : undefined;

  const tabs: { id: Tab; label: string; icon: ReactNode }[] = [
    { id: 'today', label: 'Today', icon: <SunIcon /> },
    { id: 'todos', label: 'To-dos', icon: <ListIcon /> },
    { id: 'notes', label: 'Notes', icon: <NoteIcon /> },
    ...(meetings ? [{ id: 'meetings' as Tab, label: 'Meetings', icon: <PeopleIcon /> }] : []),
  ];
  const title = tabs.find((t) => t.id === tab)?.label ?? 'Jot';

  if (note) return <NotePage note={note} data={data} back={() => setOpen(null)} />;

  return (
    <div className="m-app">
      <header className="m-top">
        <div>
          <button className="m-space" style={{ color: space.color }} onClick={() => setSpaces(true)}>
            {space.name} ▾
          </button>
          <h1>{title}</h1>
        </div>
        <SyncPill />
      </header>
      <main className="m-body">
        {tab === 'today' && <TodayTab data={data} setData={setData} openNote={setOpen} openTodo={setSheet} />}
        {tab === 'todos' && <TodosTab data={data} setData={setData} openTodo={setSheet} />}
        {tab === 'notes' && <NotesTab data={data} openNote={setOpen} loose={!meetings} />}
        {tab === 'meetings' && <MeetingsTab data={data} openNote={setOpen} />}
      </main>
      <button className="m-fab" aria-label="Add" onClick={() => setCapture(true)}>
        <svg viewBox="0 0 24 24">
          <path d="M12 5v14M5 12h14" />
        </svg>
      </button>
      <nav className="m-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            {t.icon}
            {t.label}
          </button>
        ))}
      </nav>
      {todo && <TodoSheet todo={todo} setData={setData} close={() => setSheet(null)} />}
      {capture && <CaptureSheet setData={setData} close={() => setCapture(false)} />}
      {spaces && (
        <Sheet close={() => setSpaces(false)}>
          <div className="m-sheet-title">Spaces</div>
          <SpaceList />
        </Sheet>
      )}
    </div>
  );
}

function SyncPill() {
  const s = useSyncStatus();
  const waiting = 'waiting' in s ? s.waiting : 0;
  const [cls, text] =
    s.state === 'synced'
      ? ['ok', 'Synced']
      : s.state === 'syncing'
        ? ['busy', waiting ? `Syncing ${waiting}` : 'Syncing']
        : s.state === 'offline'
          ? ['wait', waiting ? `Offline · ${waiting} waiting` : 'Offline']
          : s.state === 'signed-out'
            ? ['bad', 'Connect again']
            : ['bad', "Can't sync"];
  return (
    <button
      className={`m-sync ${cls}`}
      title={s.state === 'error' ? s.error : undefined}
      onClick={() => (s.state === 'signed-out' ? void signIn() : void cloudFolder().sync())}
    >
      <span className="m-dot" />
      {text}
    </button>
  );
}

// ---- To-dos ----

const isLate = (t: Todo, today: string) => !!t.due && (t.due < today || (t.due === today && !!t.dueTime && t.dueTime < new Date().toTimeString().slice(0, 5)));

function TodoRow({ t, setData, open }: { t: Todo; setData: SetData; open: (id: string) => void }) {
  const today = todayKey();
  const tags = todoTags(t);
  const p = priorityOf(t);
  const toggle = () =>
    setData((d) => ({ ...d, todos: d.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done, doneAt: x.done ? undefined : Date.now(), startedAt: undefined } : x)) }));
  return (
    <div className={`m-todo${t.done ? ' done' : ''}`}>
      <button className={`m-box${t.done ? ' on' : ''}`} aria-label={t.done ? 'Not done' : 'Done'} onClick={toggle} />
      <button className="m-todo-text" onClick={() => open(t.id)}>
        <span className="m-title">{plainTitle(t.title) || t.title}</span>
        {(t.due || tags.length > 0 || p > 0 || t.startedAt) && !t.done && (
          <span className="m-meta">
            {t.due && (
              <span className={`m-chip ${isLate(t, today) ? 'late' : t.due === today ? 'due' : ''}`}>
                {t.due === today && t.dueTime ? t.dueTime : dayLabel(t.due)}
                {t.due !== today && t.dueTime ? ` ${t.dueTime}` : ''}
              </span>
            )}
            {t.startedAt && <span className="m-chip started">Started</span>}
            {p > 0 && <span className="m-chip pri">{p === 2 ? '!!' : '!'}</span>}
            {tags.map((tag) => (
              <span key={tag} className="m-chip tag">
                #{tag}
              </span>
            ))}
          </span>
        )}
      </button>
    </div>
  );
}

function Section({ title, children, empty }: { title: string; children: ReactNode[]; empty?: string }) {
  if (!children.length && !empty) return null;
  return (
    <section>
      <h2 className="m-sec">{title}</h2>
      <div className="m-card">{children.length ? children : <div className="m-empty">{empty}</div>}</div>
    </section>
  );
}

const byDue = (a: Todo, b: Todo) => (a.due ?? '9').localeCompare(b.due ?? '9') || (a.dueTime ?? '99').localeCompare(b.dueTime ?? '99') || priorityOf(b) - priorityOf(a);

function TodosTab({ data, setData, openTodo }: { data: Data; setData: SetData; openTodo: (id: string) => void }) {
  const today = todayKey();
  const week = addDays(7);
  const open = data.todos.filter((t) => !t.done);
  const groups: [string, Todo[]][] = [
    ['Overdue', open.filter((t) => t.due && t.due < today)],
    ['Today', open.filter((t) => t.due === today)],
    ['This week', open.filter((t) => t.due && t.due > today && t.due <= week)],
    ['Later', open.filter((t) => t.due && t.due > week)],
    ['No date', open.filter((t) => !t.due)],
  ];
  if (!open.length) return <div className="m-blank">Nothing to do. Add one with +.</div>;
  return (
    <>
      {groups.map(([name, list]) => (
        <Section key={name} title={name}>
          {list.sort(byDue).map((t) => (
            <TodoRow key={t.id} t={t} setData={setData} open={openTodo} />
          ))}
        </Section>
      ))}
    </>
  );
}

function TodayTab({ data, setData, openNote, openTodo }: { data: Data; setData: SetData; openNote: (id: string) => void; openTodo: (id: string) => void }) {
  const today = todayKey();
  const meetings = shows(data.space, 'meetings')
    ? data.notes
        .filter((n) => n.entries)
        .map((n) => ({ n, next: nextMeeting(n, today) }))
        .filter((m) => m.next?.date === today)
        .sort((a, b) => (a.next?.at ?? '99').localeCompare(b.next?.at ?? '99'))
    : [];
  const due = data.todos.filter((t) => !t.done && t.due && t.due <= today).sort(byDue);
  const done = data.todos.filter((t) => t.done && t.doneAt && dayKey(new Date(t.doneAt)) === today).sort((a, b) => (a.doneAt ?? 0) - (b.doneAt ?? 0));
  return (
    <>
      {meetings.length > 0 && (
        <Section title="Meetings">
          {meetings.map(({ n, next }) => (
            <button key={n.id} className="m-meeting" onClick={() => openNote(n.id)}>
              <span className="m-bar" />
              <span>
                <b>{n.title || 'Untitled'}</b>
                <small>{next?.at ?? 'Today'}</small>
              </span>
            </button>
          ))}
        </Section>
      )}
      <Section title="Due today" empty="Nothing due today.">
        {due.map((t) => (
          <TodoRow key={t.id} t={t} setData={setData} open={openTodo} />
        ))}
      </Section>
      <Section title="Done today">
        {done.map((t) => (
          <TodoRow key={t.id} t={t} setData={setData} open={openTodo} />
        ))}
      </Section>
    </>
  );
}

// ---- Notes ----

const snippet = (n: Note) =>
  (n.entries ? [...n.entries].sort((a, b) => b.date.localeCompare(a.date))[0]?.body ?? '' : n.body)
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/<!--.*?-->/g, '')
    .replace(/[#>*_`[\]-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 90);

function NoteRow({ n, open, detail }: { n: Note; open: (id: string) => void; detail?: string }) {
  return (
    <button className="m-note" onClick={() => open(n.id)}>
      <b>{n.title || 'Untitled'}</b>
      <small>{detail ?? snippet(n) ?? ''}</small>
    </button>
  );
}

function NotesTab({ data, openNote, loose }: { data: Data; openNote: (id: string) => void; loose: boolean }) {
  const recent = (a: Note, b: Note) => b.updatedAt - a.updatedAt;
  const cols = [...(data.collections ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const other = loose ? data.notes.filter((n) => !n.collection && !n.entries).sort(recent) : [];
  if (!cols.length && !other.length) return <div className="m-blank">No notes yet.</div>;
  return (
    <>
      {cols.map((c) => (
        <Section key={c.id} title={c.name}>
          {data.notes
            .filter((n) => n.collection === c.id)
            .sort(recent)
            .map((n) => (
              <NoteRow key={n.id} n={n} open={openNote} />
            ))}
        </Section>
      ))}
      <Section title="Other notes">
        {other.map((n) => (
          <NoteRow key={n.id} n={n} open={openNote} />
        ))}
      </Section>
    </>
  );
}

function MeetingsTab({ data, openNote }: { data: Data; openNote: (id: string) => void }) {
  const today = todayKey();
  const recurring = data.notes.filter((n) => n.entries && !n.collection);
  const next = new Map(recurring.map((n) => [n.id, nextMeeting(n, today)]));
  recurring.sort((a, b) => (next.get(a.id)?.date ?? '9').localeCompare(next.get(b.id)?.date ?? '9'));
  const once = data.notes.filter((n) => !n.entries && !n.collection).sort((a, b) => b.updatedAt - a.updatedAt);
  return (
    <>
      <Section title="Regular" empty="No regular meetings.">
        {recurring.map((n) => {
          const nm = next.get(n.id);
          return <NoteRow key={n.id} n={n} open={openNote} detail={nm ? `Next: ${dayLabel(nm.date)}${nm.at ? ` ${nm.at}` : ''}` : snippet(n)} />;
        })}
      </Section>
      <Section title="One-off">
        {once.map((n) => (
          <NoteRow key={n.id} n={n} open={openNote} />
        ))}
      </Section>
    </>
  );
}

function NotePage({ note, data, back }: { note: Note; data: Data; back: () => void }) {
  useEffect(() => {
    // The phone's back swipe / button closes the note rather than leaving the app.
    history.pushState({ note: note.id }, '');
    const onPop = () => back();
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [note.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const collection = note.collection ? data.collections?.find((c) => c.id === note.collection) : undefined;
  const doc = useRef<HTMLElement>(null);
  // Each picture's link comes from Dropbox (it lasts a few hours).
  useEffect(() => {
    for (const img of doc.current?.querySelectorAll<HTMLImageElement>('img[src^="#jot-image:"]') ?? []) {
      const path = decodeURIComponent(img.getAttribute('src')!.slice('#jot-image:'.length));
      img.removeAttribute('src');
      cloudFolder()
        .imageUrl(path)
        .then((url) => (img.src = url))
        .catch(() => img.replaceWith(Object.assign(document.createElement('p'), { className: 'm-quiet', textContent: `Picture not available offline: ${path.split('/').pop()}` })));
    }
  });
  const entries = note.entries ? [...note.entries].sort((a, b) => b.date.localeCompare(a.date)) : null;
  return (
    <div className="m-app m-page">
      <header className="m-nav">
        <button onClick={() => history.back()}>‹ Back</button>
      </header>
      <article className="m-doc" ref={doc}>
        <h1>{note.title || 'Untitled'}</h1>
        <div className="m-sub">{collection ? collection.name : entries ? 'Regular meeting' : 'Note'}</div>
        {entries ? (
          entries.map((e) => (
            <section key={e.id} className="m-entry">
              <h2>{dayLabel(e.date, true)}</h2>
              <div dangerouslySetInnerHTML={{ __html: markdownHtml(e.body, imageSrc) || '<p class="m-quiet">Nothing written.</p>' }} />
            </section>
          ))
        ) : (
          <div dangerouslySetInnerHTML={{ __html: markdownHtml(note.body, imageSrc) }} />
        )}
      </article>
    </div>
  );
}

// ---- Sheets ----

function Sheet({ close, children }: { close: () => void; children: ReactNode }) {
  return (
    <div className="m-sheet-wrap" onClick={close}>
      <div className="m-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="m-grab" />
        {children}
      </div>
    </div>
  );
}

/** The next Saturday (today if it's Saturday), and the Monday after this week. */
const weekend = () => {
  const d = new Date();
  d.setDate(d.getDate() + ((6 - d.getDay() + 7) % 7));
  return dayKey(d);
};
const nextWeek = () => {
  const d = new Date();
  d.setDate(d.getDate() + (((8 - d.getDay()) % 7) || 7));
  return dayKey(d);
};
const DATES: [string, () => string | undefined][] = [
  ['Today', () => todayKey()],
  ['Tomorrow', () => addDays(1)],
  ['This weekend', weekend],
  ['Next week', nextWeek],
  ['No date', () => undefined],
];

function TodoSheet({ todo, setData, close }: { todo: Todo; setData: SetData; close: () => void }) {
  const set = (p: Partial<Todo>) => {
    setData((d) => ({ ...d, todos: d.todos.map((t) => (t.id === todo.id ? { ...t, ...p } : t)) }));
    close();
  };
  return (
    <Sheet close={close}>
      <div className="m-sheet-title">{plainTitle(todo.title) || todo.title}</div>
      <div className="m-list">
        {DATES.map(([label, when]) => {
          const day = when();
          return (
            <button key={label} className={todo.due === day ? 'on' : ''} onClick={() => set({ due: day, ...(day ? {} : { dueTime: undefined }) })}>
              {label}
              <small>{day ? parseDay(day).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : ''}</small>
            </button>
          );
        })}
      </div>
      <div className="m-list">
        <button onClick={() => set({ done: !todo.done, doneAt: todo.done ? undefined : Date.now(), startedAt: undefined })}>{todo.done ? 'Not done' : 'Done'}</button>
        <button
          className="red"
          onClick={() => {
            setData((d) => trashTodo(d, todo.id));
            close();
          }}
        >
          Move to Trash
        </button>
      </div>
    </Sheet>
  );
}

function CaptureSheet({ setData, close }: { setData: SetData; close: () => void }) {
  const [kind, setKind] = useState<'todo' | 'note'>(() => (localStorage.getItem('jot.capture.kind') === 'note' ? 'note' : 'todo'));
  const [text, setText] = useState('');
  const [due, setDue] = useState<string | undefined>(undefined);
  useEffect(() => localStorage.setItem('jot.capture.kind', kind), [kind]);
  const add = () => {
    const t = text.trim();
    if (!t) return;
    const now = Date.now();
    if (kind === 'note') {
      const [first, ...rest] = t.split('\n');
      setData((d) => ({ ...d, notes: [...d.notes, { id: uid(), title: first.trim(), body: rest.join('\n').trim(), createdAt: now, updatedAt: now }] }));
    } else {
      setData((d) => ({ ...d, todos: [...d.todos, { id: uid(), title: t.replace(/\s+/g, ' '), done: false, createdAt: now, ...(due ? { due } : {}) }] }));
    }
    close();
  };
  return (
    <Sheet close={close}>
      <div className="m-seg">
        <button className={kind === 'todo' ? 'on' : ''} onClick={() => setKind('todo')}>
          To-do
        </button>
        <button className={kind === 'note' ? 'on' : ''} onClick={() => setKind('note')}>
          Note
        </button>
      </div>
      <textarea
        className="m-field"
        autoFocus
        rows={kind === 'note' ? 5 : 2}
        placeholder={kind === 'todo' ? 'Call @mum about Sunday #family !' : 'Title on the first line…'}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => kind === 'todo' && e.key === 'Enter' && (e.preventDefault(), add())}
      />
      {kind === 'todo' && (
        <div className="m-quick">
          {DATES.slice(0, 4).map(([label, when]) => {
            const day = when()!;
            return (
              <button key={label} className={due === day ? 'on' : ''} onClick={() => setDue(due === day ? undefined : day)}>
                {label}
              </button>
            );
          })}
        </div>
      )}
      <button className="m-add" disabled={!text.trim()} onClick={add}>
        Add {kind === 'todo' ? 'to-do' : 'note'}
      </button>
    </Sheet>
  );
}

// ---- Icons ----

const I = ({ children }: { children: ReactNode }) => <svg viewBox="0 0 24 24">{children}</svg>;
const SunIcon = () => (
  <I>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5 19 19M5 19l1.5-1.5M17.5 6.5 19 5" />
  </I>
);
const ListIcon = () => (
  <I>
    <circle cx="5" cy="7" r="1.5" />
    <circle cx="5" cy="17" r="1.5" />
    <path d="M10 7h10M10 17h10" />
  </I>
);
const NoteIcon = () => (
  <I>
    <path d="M6 3h9l4 4v14H6z" />
    <path d="M9 12h7M9 16h5" />
  </I>
);
const PeopleIcon = () => (
  <I>
    <circle cx="9" cy="8" r="3" />
    <path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6" />
    <circle cx="17" cy="9" r="2.4" />
    <path d="M16 14.2c2.8.3 5 2.6 5 5.8" />
  </I>
);

/** The spaces in Jot's Dropbox folder; tapping one switches to it. */
function SpaceList() {
  const [list, setList] = useState<{ name: string; spaceJson: string | null }[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    listSpaces()
      .then(setList)
      .catch((e) => setProblem(String(e instanceof Error ? e.message : e)));
  }, []);
  if (problem) return <p className="m-problem">{problem}</p>;
  if (!list) return <p className="m-quiet">Looking in Dropbox…</p>;
  const here = currentSpace().toLowerCase();
  const spaces = list.filter((s) => s.spaceJson !== null || s.name.toLowerCase() === here);
  if (!spaces.length) return <p className="m-quiet">No spaces in Dropbox/Apps/Jot yet.</p>;
  return (
    <div className="m-list">
      {spaces.map((s) => {
        const look = spaceLook(readSpace(s.spaceJson), s.name);
        const on = s.name.toLowerCase() === here;
        return (
          <button key={s.name} className={on ? 'on' : ''} onClick={() => (on ? undefined : switchSpace(s.name))}>
            <span>
              <span className="m-swatch" style={{ background: look.color }} />
              {look.name}
            </span>
            <small>{on ? 'Open' : ''}</small>
          </button>
        );
      })}
    </div>
  );
}
