import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { PaneDivider } from './PaneDivider';
import { TodosView } from './TodosView';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { Participants, ParticipantsChip, personColor } from './People';
import { DatePicker } from './DatePicker';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, ago, dayLabel, initials, personFor, recurringBadge, tagColor, noteTag, restore, retag, slugTag, tagStyle, tagsOf, todayKey, todoTags, trashEntry, trashNote, uid, type Data, type Entry, type Note } from './store';
import { firstImage, IMAGE_MD, NoteThumb } from './NoteImage';
import { FormatBar } from './FormatBar';
import { copyText, entrySummary, noteSummary, type SummaryStyle } from './summary';
import { fillTemplate, groupTemplates, templateById, templateText, useTemplates } from './templates';
import { hasMeetingPeople, regularsOf, REGULAR_MIN, REGULAR_WINDOW } from './regulars';

type Props = { tag?: string; data: Data; setData: Dispatch<SetStateAction<Data>> };

const isRecurring = (n: Note) => Array.isArray(n.entries);
/** A recurring note with one other person: one person attached, or titled "1:1 with …". */
const isOneToOne = (n: Note) => n.people?.length === 1 || /^1[:-]1\b/i.test(n.title.trim());
/** "20 Nov" (or "Fri 20 Nov"), with the year only when it isn't this year. */
const shortDate = (key: string, weekday = false) => {
  const d = new Date(`${key}T12:00`);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString('en-GB', { ...(weekday ? { weekday: 'short' } : {}), day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
};
/** An entry nothing was written in: empty, or just its note's template as it started. */
const untouched = (e: Entry, n: Note) => !e.body.trim() || (!!n.template && e.body.trim() === templateText(n.template).trim());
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
  // From the palette: start a new note.
  const createRef = useRef<(recur: boolean) => void>(() => {});
  useEffect(() => {
    const onNew = (e: Event) => createRef.current((e as CustomEvent<boolean>).detail);
    window.addEventListener('jot:new-note', onNew);
    return () => window.removeEventListener('jot:new-note', onNew);
  }, []);

  // Leaving a note: throw it away if nothing was written; drop a recurring note's empty entries.
  const select = (id: string | null) => {
    if (open && open.id !== id) {
      if (isBlank(open)) setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== open.id) }));
      else if (open.entries?.some((e) => untouched(e, open)))
        setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === open.id ? { ...n, entries: n.entries!.filter((e) => !untouched(e, n)) } : n)) }));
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
  createRef.current = create;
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
    const note = data.notes.find((n) => n.id === noteId);
    if (!entry.body.trim() || (note && untouched(entry, note))) {
      setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entry.id) } : n)) }));
      return;
    }
    setData((d) => trashEntry(d, noteId, entry.id));
    offerUndo(`Moved the ${dayLabel(entry.date, true)} entry to Trash`, () => setData((d) => restore(d, entry.id)));
  };

  const card = (n: Note) => {
    const latest = n.entries?.[0];
    const source = latest ? latest.body : n.body;
    const text = source.replace(IMAGE_MD, '').replace(/\s+/g, ' ').trim();
    const picture = firstImage(source);
    return (
      <button key={n.id} type="button" className={`note-card${n.id === openId ? ' on' : ''}${n.id === fresh ? ' fresh' : ''}`} onClick={() => select(n.id)}>
        <span className="note-card-title">
          {isRecurring(n) && <Icon.Repeat width={13} height={13} className="c-purple" />}
          {n.title.trim() || (isRecurring(n) ? 'New recurring note' : 'New note')}
        </span>
        <span className="note-card-snippet">{text || (picture ? '' : 'No additional text')}</span>
        {picture && <NoteThumb src={picture} />}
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

  /** A recurring note as a row: a face (a 1:1's person, or a group meeting's people), its name, and the date
   *  you last wrote it up. Only the date, never "today" or "next": it isn't tied to a calendar, and meetings move. */
  const row = (n: Note) => {
    const badge = recurringBadge(n, data.people);
    const latest = n.entries?.find((e) => e.body.trim()) ?? n.entries?.[0];
    const label = n.title.trim() || 'New recurring note';
    const one = isOneToOne(n);
    const name = one && badge.person ? badge.person.name : one ? label.replace(/^1[:-]1\s+with\s+/i, '') : label;
    const everyone = one ? [] : regularsOf(n).map((h) => personFor(data.people, h)).filter((p) => !!p);
    // Up to three faces in a row; with more, two and a "+N".
    const faces = everyone.length > 3 ? everyone.slice(0, 2) : everyone;
    const count = n.entries!.length;
    return (
      <button
        key={n.id}
        type="button"
        className={n.id === openId ? 'recur-row on' : 'recur-row'}
        title={`${label}${everyone.length ? `\n${everyone.map((p) => p!.name).join(', ')}` : ''}\n${count} ${count === 1 ? 'entry' : 'entries'}${latest ? ` · last ${shortDate(latest.date, true)}` : ''}`}
        onClick={() => select(n.id)}
      >
        {one ? (
          <span className="recur-face" style={{ background: badge.color }}>
            {badge.text}
          </span>
        ) : faces.length ? (
          <span className="recur-faces">
            {faces.map((p) => (
              <span key={p!.handle} className="recur-face" style={{ background: personColor(p!.handle) }}>
                {initials(p!.name)}
              </span>
            ))}
            {everyone.length > faces.length && <span className="recur-face more">+{everyone.length - faces.length}</span>}
          </span>
        ) : (
          <span className="recur-face crowd">
            <Icon.People width={13} height={13} />
          </span>
        )}
        <span className="recur-name">{name}</span>
        {latest && <span className="recur-when">{shortDate(latest.date)}</span>}
      </button>
    );
  };
  const ones = recurring.filter(isOneToOne);
  const groups = recurring.filter((n) => !isOneToOne(n));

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
          {ones.length > 0 && (
            <>
              {groups.length > 0 && <div className="recur-sub">1:1s</div>}
              <div className="recur-list">{ones.map(row)}</div>
            </>
          )}
          {groups.length > 0 && (
            <>
              {ones.length > 0 && <div className="recur-sub">Meetings</div>}
              <div className="recur-list">{groups.map(row)}</div>
            </>
          )}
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
      <PaneDivider kind="list" />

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
    <div className={autoFocus ? 'editor-inner single fresh' : 'editor-inner single'}>
      <div className="editor-bar">
        <FormatBar />
        <span className="editor-actions">
          <span className="editor-meta" title={`Edited ${ago(note.updatedAt).toLowerCase()}`}>
            {words} {words === 1 ? 'word' : 'words'}
          </span>
          <CopyMenu make={(style) => noteSummary(data, note, style)} />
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
        {/* Laid out like a recurring note: Actions on a sheet, then the writing on its own sheet. */}
        {actions}
        <section className="body-sheet">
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
        </section>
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
  // A 1:1 is always the same two people, so its entries don't ask who was there.
  const oneToOne = /^1:1\b/.test(note.title.trim()) || (note.people?.length ?? 0) === 1;
  /** The entry you clicked into: only it shows its bin and lets you change its date. */
  const [selectedId, setSelectedId] = useState<string | null>(null);
  useEffect(() => {
    if (!selectedId) return;
    // Clicking anywhere else lets it go (but not the formatting bars, which act on it).
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!t.closest?.('.entry, .fmt-bar, .fmt-float, .fmt-menu, .people-pop, .datepicker')) setSelectedId(null);
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [selectedId]);
  const today = todayKey();
  const tags = tagsOf(note);

  const template = templateById(note.template);
  // Where typing starts in an entry that's still just its template.
  const startAt = template ? fillTemplate(template).cursor : -1;
  const setEntries = (next: Entry[]) => onChange({ entries: [...next].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt) });
  const addEntry = () => {
    // Today's entry already started and empty: go to it rather than adding another.
    const existing = entries.find((e) => e.date === today && untouched(e, note));
    if (existing) return setFocusId(existing.id);
    // Who's here starts as whoever was there last time (people change, so not the note's own list).
    // A 1:1 is always the same two of you, so its entries stay without people.
    const last = entries.find((x) => x.people?.length)?.people ?? note.people;
    // With a template, the entry starts from it.
    const e = { ...newEntry(), ...(template ? { body: fillTemplate(template).text } : {}), ...(!oneToOne && last?.length ? { people: [...last] } : {}) };
    setEntries([e, ...entries]);
    setFocusId(e.id);
  };
  // From the palette or Today: "New entry in …" for this note.
  const addRef = useRef(addEntry);
  addRef.current = addEntry;
  useEffect(() => {
    const onNew = (e: Event) => (e as CustomEvent<string>).detail === note.id && addRef.current();
    window.addEventListener('jot:new-entry', onNew);
    return () => window.removeEventListener('jot:new-entry', onNew);
  }, [note.id]);
  const visible = showAll ? entries : entries.slice(0, SHOWN);
  // The most recent entry before today: the context to read before writing today's.
  const lastTimeId = entries.find((e) => e.date < today)?.id;

  return (
    <div className={autoFocus ? 'editor-inner recurring fresh' : 'editor-inner recurring'}>
      <div className="editor-bar">
        <FormatBar />
        <span className="editor-actions">
          <span className="editor-meta">
            {entries.length} {entries.length === 1 ? 'entry' : 'entries'}
          </span>
          <button type="button" className="icon-btn" title="Delete recurring note and all its entries" onClick={onDelete}>
            <Icon.Trash />
          </button>
        </span>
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
        {/* A 1:1's person is the note, so it stays editable. A group meeting's own meetings say who came:
            once they do, the top just sums up who usually comes, and changes when they do. */}
        {oneToOne || !hasMeetingPeople(note) ? (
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
        ) : (
          <Regulars handles={regularsOf(note)} data={data} />
        )}
        {tags.length > 0 && (
          <div className="recur-bar">
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}

        {actions}
        {/* Actions and Meetings each sit on their own white sheet; "New entry" sits with the meetings it makes. */}
        <section className="meetings-sheet">
          <div className="entries-divider">
            <h3>Meetings</h3>
            {entries.length > 0 && <span className="note-actions-count">{entries.length}</span>}
            <i />
            <TemplatePicker value={note.template} onChange={(t) => onChange({ template: t })} />
            <button type="button" className="entries-new" onClick={addEntry}>
              <Icon.Plus width={13} height={13} /> New entry
            </button>
          </div>
          <div className="entries">
            {visible.map((e, i) => (
              <EntryBlock
                key={e.id}
                entry={e}
                data={data}
                setData={setData}
                // Last time: the nearest earlier entry with people; else the note's regulars.
                lastTimePeople={entries.slice(entries.indexOf(e) + 1).find((x) => x.people?.length)?.people ?? note.people}
                note={note}
                latest={i === 0}
                lastTime={e.id === lastTimeId}
                focus={focusId === e.id}
                focusAt={untouched(e, note) && e.body ? startAt : undefined}
                selected={selectedId === e.id}
                oneToOne={oneToOne}
                onSelect={() => setSelectedId(e.id)}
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
        </section>
      </div>
    </div>
  );
}

function EntryBlock({
  entry,
  data,
  setData,
  lastTimePeople,
  note,
  latest,
  lastTime,
  focus,
  focusAt,
  selected,
  onSelect,
  oneToOne,
  onChange,
  onDelete,
}: {
  /** Where the cursor goes when it's focused (an entry that's just its template). */
  focusAt?: number;
  entry: Entry;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  /** Who came last time, offered as "Same as last time". */
  lastTimePeople?: string[];
  note: Note;
  latest: boolean;
  lastTime: boolean;
  focus: boolean;
  selected: boolean;
  onSelect: () => void;
  /** A 1:1: no "+ People" (anyone already added still shows). */
  oneToOne: boolean;
  onChange: (p: Partial<Entry>) => void;
  onDelete: () => void;
}) {
  const addPersonNamed = useAddPerson(data, setData);
  const ref = useRef<MarkdownEditorHandle>(null);
  const [picking, setPicking] = useState(false);
  const wasSelected = useRef(false);
  useEffect(() => {
    if (!selected) setPicking(false);
  }, [selected]);
  useEffect(() => {
    if (focus) ref.current?.focus(focusAt);
  }, [focus]);
  // "Fri 20 Nov": the weekday first and quieter, like a calendar (the year only when it isn't this year).
  const day = new Date(`${entry.date}T12:00`);
  const thisYear = day.getFullYear() === new Date().getFullYear();
  const date = day.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'short' });
  const full = day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

  return (
    <section className={`entry${latest ? ' latest' : ''}${selected ? ' selected' : ''}`} onMouseDown={onSelect} onFocus={onSelect}>
      <header className="entry-head">
        <button
          type="button"
          className="entry-date"
          title={selected ? `${full} · Change date` : full}
          aria-label={full}
          onMouseDown={(e) => {
            // The first click just picks the entry; once it's picked, the date opens the calendar.
            e.stopPropagation();
            wasSelected.current = selected;
            onSelect();
          }}
          onClick={() => wasSelected.current && setPicking((p) => !p)}
        >
          <span className="entry-weekday">{weekday}</span> {date}
        </button>
        {entry.date === todayKey() && <span className="entry-pill">Today</span>}
        {lastTime && <span className="entry-pill quiet">Last time</span>}
        {entry.date > todayKey() && <span className="entry-pill quiet">Upcoming</span>}
        <span className="grow" />
        {(!oneToOne || (entry.people?.length ?? 0) > 0) && <ParticipantsChip value={entry.people ?? []} data={data} setData={setData} onChange={(people) => onChange({ people })} lastTime={lastTimePeople} label="Who's here" />}
        <span className="entry-copy">
          <CopyMenu small make={(style) => entrySummary(data, note, entry, style)} />
        </span>
        <button type="button" className="icon-btn sm entry-delete" title="Delete entry" onClick={onDelete}>
          <Icon.Trash width={14} height={14} />
        </button>
        {picking && <DatePicker value={entry.date} onPick={(d) => d && onChange({ date: d })} onClose={() => setPicking(false)} />}
      </header>
      <MarkdownEditor
        ref={ref}
        className="entry-body"
        label="Entry"
        value={entry.body}
        placeholder="What came up this time? @ to mention someone"
        onChange={(b) => onChange({ body: b })}
        imagePrefix={`${note.title} ${entry.date}`}
        people={data.people}
        onAddPerson={addPersonNamed}
      />
    </section>
  );
}

/** A copy button with a small menu: the note or meeting written up as markdown, or for Slack. */
function CopyMenu({ make, small }: { make: (style: SummaryStyle) => string; small?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const notice = useOfferUndo();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const copy = async (style: SummaryStyle) => {
    setOpen(false);
    const ok = await copyText(make(style));
    notice(ok ? (style === 'slack' ? 'Copied for Slack' : 'Copied as Markdown') : 'Couldn’t copy');
  };
  return (
    <span className="copy-menu" ref={box}>
      <button type="button" className={small ? 'icon-btn sm' : 'icon-btn'} title="Copy a summary to paste elsewhere" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon.Copy width={small ? 14 : 17} height={small ? 14 : 17} />
      </button>
      {open && (
        <span className="fmt-menu right copy-pop" role="menu">
          <span className="tpl-head">Copy summary</span>
          <button type="button" role="menuitem" className="fmt-menu-item" onClick={() => copy('markdown')}>
            <span>As Markdown</span>
            <kbd>Docs, GitHub</kbd>
          </button>
          <button type="button" role="menuitem" className="fmt-menu-item" onClick={() => copy('slack')}>
            <span>For Slack</span>
            <kbd>Slack, email</kbd>
          </button>
        </span>
      )}
    </span>
  );
}

/** "Template ▾" by New entry: what each new entry in this recurring note starts from. */
function TemplatePicker({ value, onChange }: { value?: string; onChange: (id: string | undefined) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  const templates = useTemplates();
  const current = templateById(value);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);
  const pick = (id: string | undefined) => {
    onChange(id);
    setOpen(false);
  };
  return (
    <span className="tpl-pick" ref={box}>
      <button type="button" className={current ? 'tpl-pick-btn on' : 'tpl-pick-btn'} title="New entries start from this template" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {current ? current.name : 'No template'}
        <svg viewBox="0 0 10 10" width="9" height="9" aria-hidden="true">
          <path d="M2 3.5l3 3 3-3" />
        </svg>
      </button>
      {open && (
        <span className="fmt-menu tpl-menu right" role="menu">
          <span className="tpl-scroll">
            <span className="tpl-head">New entries start with</span>
            <button type="button" role="menuitemradio" aria-checked={!current} className={`fmt-menu-item${!current ? ' on' : ''}`} onClick={() => pick(undefined)}>
              <span>Nothing (blank)</span>
            </button>
            {groupTemplates(templates).map(([group, list]) => (
              <span key={group} className="tpl-group">
                <span className="tpl-head">{group}</span>
                {list.map((t) => (
                  <button key={t.id} type="button" role="menuitemradio" aria-checked={t.id === value} className={`fmt-menu-item${t.id === value ? ' on' : ''}`} onClick={() => pick(t.id)}>
                    <span>{t.name}</span>
                  </button>
                ))}
              </span>
            ))}
          </span>
        </span>
      )}
    </span>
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
        {open > 0 && <span className="note-actions-count">{open} open</span>}
        <span className="grow" />
        {tag && (
          <span className="tag" style={tagStyle(tag)}>
            #{tag}
          </span>
        )}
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

/** Who usually comes to a group meeting: faces that fan out on hover (each says its name), then their names. */
function Regulars({ handles, data }: { handles: string[]; data: Data }) {
  const names = handles.map((h) => personFor(data.people, h)?.name ?? h);
  const shown = names.length <= 4 ? names.join(', ').replace(/, ([^,]*)$/, ' and $1') : `${names.slice(0, 3).join(', ')} and ${names.length - 3} more`;
  return (
    <div className="regulars">
      <span className="regulars-label">Regulars</span>
      {handles.length > 0 && (
        <span className="people-stack" aria-hidden="true">
          {handles.map((h, i) => (
            <i key={h} data-name={names[i]} style={{ background: personColor(h), zIndex: 50 - i }}>
              {initials(names[i])}
            </i>
          ))}
        </span>
      )}
      <span className="regulars-names" aria-label={`Regulars: ${names.join(', ')}`}>
        {handles.length ? shown : 'No one yet'}
      </span>
      <span
        className="regulars-info"
        tabIndex={0}
        title={`Who usually comes: anyone at ${REGULAR_MIN} or more of the last ${REGULAR_WINDOW} meetings.\nTo change who was at a meeting, use the faces on that meeting.`}
      >
        i
      </span>
    </div>
  );
}
