import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { TodosView } from './TodosView';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { Participants } from './People';
import { DatePicker } from './DatePicker';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, ago, dayLabel, personFor, recurringBadge, noteTag, restore, retag, slugTag, tagStyle, tagsOf, todayKey, todoTags, trashEntry, trashNote, uid, type Data, type Entry, type Note } from './store';
import { IMAGE_MD } from './NoteImage';

type Props = { tag?: string; data: Data; setData: Dispatch<SetStateAction<Data>> };

const isRecurring = (n: Note) => Array.isArray(n.entries);
/** A note nobody wrote anything in. */
const isBlank = (n: Note) => !n.title.trim() && !n.body.trim() && !(n.entries ?? []).some((e) => e.body.trim());

export function NotesView({ tag, data, setData }: Props) {
  const matching = data.notes.filter((n) => !tag || tagsOf(n).includes(tag));
  // Recurring notes: the one you last wrote an entry for first. One-time notes: newest first.
  const lastEntry = (n: Note) => n.entries?.find((e) => e.body.trim())?.date ?? '';
  const recurring = matching.filter(isRecurring).sort((a, b) => lastEntry(b).localeCompare(lastEntry(a)) || b.updatedAt - a.updatedAt);
  const oneTime = matching.filter((n) => !isRecurring(n)).sort((a, b) => b.updatedAt - a.updatedAt);
  const [openId, setOpenId] = useState<string | null>((recurring[0] ?? oneTime[0])?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = data.notes.find((n) => n.id === openId) ?? null;

  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-note', onOpen);
    return () => window.removeEventListener('jot:open-note', onOpen);
  }, []);

  // Leaving a note: throw it away if nothing was written; drop a recurring note's empty entries.
  const select = (id: string | null) => {
    if (open && open.id !== id) {
      if (isBlank(open)) setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== open.id) }));
      else if (open.entries?.some((e) => !e.body.trim()))
        setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === open.id ? { ...n, entries: n.entries!.filter((e) => e.body.trim()) } : n)) }));
    }
    setOpenId(id);
  };

  const create = (recur: boolean) => {
    const now = Date.now();
    const n: Note = recur
      ? { id: uid(), title: '', body: '', createdAt: now, updatedAt: now, entries: [newEntry(tag)] }
      : { id: uid(), title: '', body: tag ? `\n\n#${tag}` : '', createdAt: now, updatedAt: now };
    setData((d) => ({ ...d, notes: [...d.notes, n] }));
    setFresh(n.id);
    select(n.id);
  };
  const update = (patch: Partial<Note>) =>
    setData((d) => {
      const note = d.notes.find((n) => n.id === openId);
      if (!note) return d;
      let next = { ...note, ...patch, updatedAt: Date.now() };
      // Renamed: its actions' #tag follows the new title. Cleared: the old tag stays until there's a new title.
      if (patch.title !== undefined && slugTag(patch.title)) {
        const from = noteTag(note);
        const to = slugTag(patch.title);
        if (from !== to) d = retag(d, from, to);
        next = { ...next, actionTag: to };
      }
      return { ...d, notes: d.notes.map((n) => (n.id === note.id ? next : n)) };
    });
  const actions = open && <NoteActions note={open} data={data} setData={setData} />;
  const offerUndo = useOfferUndo();
  const remove = () => {
    const gone = open;
    if (!gone) return;
    const rest = [...recurring, ...oneTime].filter((n) => n.id !== gone.id);
    setData((d) => trashNote(d, gone.id));
    setOpenId(rest[0]?.id ?? null);
    offerUndo(`Moved “${gone.title || 'Untitled'}” to Trash`, () => {
      setData((d) => restore(d, gone.id));
      setOpenId(gone.id);
    });
  };
  const removeEntry = (noteId: string, entry: Entry) => {
    // An empty entry is just removed; one with writing in it goes to the Trash.
    if (!entry.body.trim()) {
      setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entry.id) } : n)) }));
      return;
    }
    setData((d) => trashEntry(d, noteId, entry.id));
    offerUndo(`Moved the ${dayLabel(entry.date, true)} entry to Trash`, () => setData((d) => restore(d, entry.id)));
  };

  const card = (n: Note) => {
    const latest = n.entries?.[0];
    const text = (latest ? latest.body : n.body).replace(IMAGE_MD, '🖼 Image').replace(/\s+/g, ' ').trim();
    return (
      <button key={n.id} type="button" className={n.id === openId ? 'note-card on' : 'note-card'} onClick={() => select(n.id)}>
        <span className="note-card-title">
          {isRecurring(n) && <Icon.Repeat width={13} height={13} className="c-purple" />}
          {n.title.trim() || (isRecurring(n) ? 'New recurring note' : 'New note')}
        </span>
        <span className="note-card-snippet">{text || 'No additional text'}</span>
        <span className="note-card-date">
          {isRecurring(n) ? (
            <>
              {n.entries!.length} {n.entries!.length === 1 ? 'entry' : 'entries'}
              {latest && ` · last ${dayLabel(latest.date, true)}`}
            </>
          ) : (
            ago(n.updatedAt)
          )}
        </span>
      </button>
    );
  };

  /** A recurring note as a tile: an avatar with its initials, and its name under it. */
  const tile = (n: Note) => {
    const badge = recurringBadge(n, data.people);
    const latest = n.entries?.[0];
    const label = n.title.trim() || 'New recurring note';
    return (
      <button
        key={n.id}
        type="button"
        className={n.id === openId ? 'recur-tile on' : 'recur-tile'}
        title={`${label}\n${n.entries!.length} ${n.entries!.length === 1 ? 'entry' : 'entries'}${latest ? ` · last ${dayLabel(latest.date, true)}` : ''}`}
        onClick={() => select(n.id)}
      >
        <span className="recur-avatar" style={{ background: badge.color }}>
          {badge.text}
        </span>
        <span className="recur-name">{badge.person && /^1[:-]1/i.test(label) ? badge.person.name : label}</span>
      </button>
    );
  };

  return (
    <div className="notes">
      <div className="note-list">
        <header className="note-list-head">
          <h2>{tag ? `#${tag}` : 'Notes'}</h2>
          <button type="button" className="icon-btn" title="New note" onClick={() => create(false)}>
            <Icon.Compose />
          </button>
        </header>
        <div className="note-list-scroll">
          <div className="note-group">
            <span>Recurring</span>
            <button type="button" className="icon-btn sm" title="New recurring note (weekly meeting, 1:1…)" onClick={() => create(true)}>
              <Icon.Plus width={14} height={14} />
            </button>
          </div>
          {recurring.length > 0 && <div className="recur-grid">{recurring.map(tile)}</div>}
          {!recurring.length && (
            <button type="button" className="note-hint" onClick={() => create(true)}>
              For meetings and 1:1s: one note with a dated entry each time.
            </button>
          )}
          {oneTime.length > 0 && (
            <div className="note-group">
              <span>Notes</span>
            </div>
          )}
          {oneTime.map(card)}
        </div>
      </div>

      <div className="editor">
        {open && isRecurring(open) ? (
          <RecurringEditor
            key={open.id}
            note={open}
            data={data}
            setData={setData}
            autoFocus={fresh === open.id}
            onChange={update}
            onDelete={remove}
            onDeleteEntry={(e) => removeEntry(open.id, e)}
            actions={actions}
          />
        ) : open ? (
          <NoteEditor
            data={data}
            setData={setData}
            key={open.id}
            note={open}
            autoFocus={fresh === open.id}
            onChange={update}
            onDelete={remove}
            actions={actions}
            onMakeRecurring={() =>
              update({
                body: '',
                entries: open.body.trim() ? [{ id: uid(), date: todayKey(), body: open.body, createdAt: Date.now() }] : [newEntry()],
              })
            }
          />
        ) : (
          <div className="editor-empty">
            <Icon.Note className="c-orange" width={40} height={40} />
            <p>Select a note, or start a new one.</p>
            <div className="editor-empty-actions">
              <button type="button" className="btn" onClick={() => create(false)}>
                New Note
              </button>
              <button type="button" className="btn secondary" onClick={() => create(true)}>
                New Recurring Note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const newEntry = (tag?: string): Entry => ({ id: uid(), date: todayKey(), body: tag ? `\n\n#${tag}` : '', createdAt: Date.now() });

function NoteEditor({
  note,
  data,
  setData,
  autoFocus,
  onChange,
  onDelete,
  onMakeRecurring,
  actions,
}: {
  note: Note;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  autoFocus: boolean;
  onChange: (p: Partial<Note>) => void;
  onDelete: () => void;
  onMakeRecurring: () => void;
  actions: ReactNode;
}) {
  const addPersonNamed = useAddPerson(data, setData);
  const body = useRef<MarkdownEditorHandle>(null);
  const words = `${note.title} ${note.body.replace(IMAGE_MD, '')}`.trim().split(/\s+/).filter((w) => w && !w.startsWith('#')).length;
  const tags = tagsOf(note);

  return (
    <div className="editor-inner">
      <div className="editor-bar">
        <span className="editor-meta">
          Edited {ago(note.updatedAt).toLowerCase()} · {words} {words === 1 ? 'word' : 'words'}
        </span>
        <span className="editor-actions">
          <button type="button" className="text-btn" title="Turn into a recurring note: this text becomes its first entry" onClick={onMakeRecurring}>
            <Icon.Repeat width={14} height={14} /> Make recurring
          </button>
          <button type="button" className="icon-btn" title="Delete note" onClick={onDelete}>
            <Icon.Trash />
          </button>
        </span>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={note.title}
          placeholder="Title"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              body.current?.focus();
            }
          }}
        />
        <Participants value={note.people ?? []} data={data} setData={setData} onChange={(people) => onChange({ people })} />
        {tags.length > 0 && (
          <div className="tags">
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}
        <MarkdownEditor
          ref={body}
          className="note-body"
          label="Note"
          value={note.body}
          placeholder="Start writing… @ to mention someone"
          onChange={(b) => onChange({ body: b })}
          imagePrefix={note.title}
          people={data.people}
          onAddPerson={addPersonNamed}
        />
        {actions}
      </div>
    </div>
  );
}

/** How many earlier entries show before "Show earlier". */
const SHOWN = 4;

/** A recurring note: a title, then a log of dated entries, newest first, each edited where it stands. */
function RecurringEditor({
  note,
  data,
  setData,
  autoFocus,
  onChange,
  onDelete,
  onDeleteEntry,
  actions,
}: {
  note: Note;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  autoFocus: boolean;
  onChange: (p: Partial<Note>) => void;
  onDelete: () => void;
  onDeleteEntry: (e: Entry) => void;
  actions: ReactNode;
}) {
  const entries = note.entries ?? [];
  const [showAll, setShowAll] = useState(false);
  const [focusId, setFocusId] = useState<string | null>(null);
  const today = todayKey();
  const tags = tagsOf(note);

  const setEntries = (next: Entry[]) => onChange({ entries: [...next].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt) });
  const addEntry = () => {
    // Today's entry already started and empty: go to it rather than adding another.
    const existing = entries.find((e) => e.date === today && !e.body.trim());
    if (existing) return setFocusId(existing.id);
    const e = newEntry();
    setEntries([e, ...entries]);
    setFocusId(e.id);
  };
  const visible = showAll ? entries : entries.slice(0, SHOWN);
  // The most recent entry before today: the context to read before writing today's.
  const lastTimeId = entries.find((e) => e.date < today)?.id;

  return (
    <div className="editor-inner">
      <div className="editor-bar">
        <span className="editor-meta">
          {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
        </span>
        <button type="button" className="icon-btn" title="Delete recurring note and all its entries" onClick={onDelete}>
          <Icon.Trash />
        </button>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={note.title}
          placeholder="Weekly team sync"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setFocusId(entries[0]?.id ?? null);
            }
          }}
        />
        <Participants
          value={note.people ?? []}
          data={data}
          setData={setData}
          label="With"
          onChange={(people) => {
            // A new recurring note with one person and no name yet is a 1:1 with them.
            const one = people.length === 1 && !note.title.trim() ? personFor(data.people, people[0]) : undefined;
            onChange(one ? { people, title: `1:1 with ${one.name}` } : { people });
          }}
        />
        <div className="recur-bar">
          {tags.map((t) => (
            <span key={t} className="tag" style={tagStyle(t)}>
              #{t}
            </span>
          ))}
          <span className="grow" />
          <button type="button" className="btn" onClick={addEntry}>
            <Icon.Plus width={14} height={14} /> New entry
          </button>
        </div>

        {actions}
        <div className="entries">
          {visible.map((e, i) => (
            <EntryBlock
              key={e.id}
              entry={e}
              data={data}
              setData={setData}
              // Last time: the nearest earlier entry with people; else the note's regulars.
              lastTimePeople={entries.slice(entries.indexOf(e) + 1).find((x) => x.people?.length)?.people ?? note.people}
              noteTitle={note.title}
              latest={i === 0}
              lastTime={e.id === lastTimeId}
              focus={focusId === e.id}
              onChange={(p) => setEntries(entries.map((x) => (x.id === e.id ? { ...x, ...p } : x)))}
              onDelete={() => onDeleteEntry(e)}
            />
          ))}
          {entries.length > SHOWN && (
            <button type="button" className="show-earlier" onClick={() => setShowAll((s) => !s)}>
              {showAll ? 'Show fewer' : `Show ${entries.length - SHOWN} earlier ${entries.length - SHOWN === 1 ? 'entry' : 'entries'}`}
            </button>
          )}
          {!entries.length && <p className="empty small">No entries yet. Add one for today.</p>}
        </div>
      </div>
    </div>
  );
}

function EntryBlock({
  entry,
  data,
  setData,
  lastTimePeople,
  noteTitle,
  latest,
  lastTime,
  focus,
  onChange,
  onDelete,
}: {
  entry: Entry;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  /** Who came last time, offered as "Same as last time". */
  lastTimePeople?: string[];
  noteTitle: string;
  latest: boolean;
  lastTime: boolean;
  focus: boolean;
  onChange: (p: Partial<Entry>) => void;
  onDelete: () => void;
}) {
  const addPersonNamed = useAddPerson(data, setData);
  const ref = useRef<MarkdownEditorHandle>(null);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  const long = new Date(`${entry.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className={latest ? 'entry latest' : 'entry'}>
      <header className="entry-head">
        <button type="button" className="entry-date" title="Change date" onMouseDown={(e) => e.stopPropagation()} onClick={() => setPicking((p) => !p)}>
          {long}
        </button>
        {entry.date === todayKey() && <span className="entry-pill">Today</span>}
        {lastTime && <span className="entry-pill quiet">Last time</span>}
        {entry.date > todayKey() && <span className="entry-pill quiet">Upcoming</span>}
        <span className="grow" />
        <button type="button" className="icon-btn sm entry-delete" title="Delete entry" onClick={onDelete}>
          <Icon.Trash width={14} height={14} />
        </button>
        {picking && <DatePicker value={entry.date} onPick={(d) => d && onChange({ date: d })} onClose={() => setPicking(false)} />}
      </header>
      <Participants value={entry.people ?? []} data={data} setData={setData} onChange={(people) => onChange({ people })} lastTime={lastTimePeople} label="Who's here" />
      <MarkdownEditor
        ref={ref}
        className="entry-body"
        label="Entry"
        value={entry.body}
        placeholder="What came up this time? @ to mention someone"
        onChange={(b) => onChange({ body: b })}
        imagePrefix={`${noteTitle} ${entry.date}`}
        people={data.people}
        onAddPerson={addPersonNamed}
      />
    </section>
  );
}

/** To-dos added inside a note. Each gets the note's title as a #tag, so To-Dos groups them under it. */
function NoteActions({ note, data, setData }: { note: Note; data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const tag = noteTag(note);
  const open = tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)).length : 0;
  return (
    <section className="note-actions">
      <h3 className="note-actions-head">
        Actions
        {tag && (
          <span className="tag" style={tagStyle(tag)}>
            #{tag}
          </span>
        )}
        {open > 0 && <span className="section-count">{open}</span>}
      </h3>
      {tag ? (
        <TodosView key={tag} scope={{ kind: 'note', tag }} data={data} setData={setData} embedded />
      ) : (
        <p className="note-actions-hint">Give the note a title to add actions. They’ll be tagged with it.</p>
      )}
    </section>
  );
}

/** For the editor's @ suggestions: adds a name to People and gives back their handle. */
function useAddPerson(data: Data, setData: Dispatch<SetStateAction<Data>>) {
  const latest = useRef(data);
  latest.current = data;
  return (name: string) => {
    const { data: next, person } = addPerson(latest.current, name);
    latest.current = next;
    setData(next);
    return person.handle;
  };
}
