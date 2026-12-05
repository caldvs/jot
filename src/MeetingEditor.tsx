/** A recurring note (a meeting): a title, then dated entries, newest first, each with its outcome. */
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { useLinkedTodos } from './LinkedTodoTools';
import { ParticipantsChip } from './People';
import { DatePicker } from './DatePicker';
import * as Icon from './icons';
import { dayLabel, parseDay, personFor, tagStyle, tagsOf, todayKey, type Data, type Entry, type Note } from './store';
import { entrySummary } from './summary';
import { fillTemplate, templateById } from './templates';
import { ScheduleSeg } from './ScheduleControl';
import { meetingDates, parseRepeats, scheduleOf, upcomingDates } from './schedule';
import { joinOutcome, splitOutcome } from './outcome';
import { newEntry, untouched } from './noteHelpers';
import { CopyMenu, TemplatePicker, useAddPerson } from './NoteControls';
import { NewBoardButton, ScratchAttachments } from './ScratchAttachments';

/** How many earlier entries show before "Show earlier". */
const SHOWN = 4;

/** A recurring note: a title, then a log of dated entries, newest first, each edited where it stands. */
export function RecurringEditor({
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
      if (!t.closest?.('.entry, .fmt-float, .fmt-menu, .people-pop, .datepicker')) setSelectedId(null);
    };
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [selectedId]);
  const today = todayKey();
  const tags = tagsOf(note);

  const template = templateById(note.template);
  // Where typing starts in an entry that's still just its template.
  const startAt = template ? fillTemplate(template).cursor : -1;
  const sorted = (next: Entry[]) => [...next].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const setEntries = (next: Entry[]) => onChange({ entries: sorted(next) });
  // With a schedule, a new entry is for the next meeting not yet written up (today's, if it's today).
  const schedule = scheduleOf(note);
  const target =
    (schedule &&
      meetingDates(schedule, today, 8).find((d) => {
        const e = entries.find((x) => x.date === d);
        return !e || untouched(e, note);
      })) ||
    today;
  const setRepeats = (repeats: string | undefined) => {
    // A new note's blank first entry, dated today when today isn't a meeting: moved to the first meeting.
    const s = parseRepeats(repeats);
    const first = s ? upcomingDates(s, 1)[0] : undefined;
    const move = first && first !== today && !entries.some((e) => e.date === first) ? entries.find((e) => e.date === today && untouched(e, note)) : undefined;
    onChange({ repeats, ...(move ? { entries: sorted(entries.map((e) => (e === move ? { ...e, date: first! } : e))) } : {}) });
  };
  const addEntry = () => {
    // That meeting's entry already started and empty: go to it rather than adding another.
    const existing = entries.find((e) => e.date === target && untouched(e, note));
    if (existing) return setFocusId(existing.id);
    // Who's here starts as whoever was there last time (people change, so not the note's own list).
    // A 1:1 is always the same two of you, so its entries stay without people.
    const last = entries.find((x) => x.people?.length)?.people ?? note.people;
    // With a template, the entry starts from it.
    const e = { ...newEntry(), date: target, ...(template ? { body: fillTemplate(template).text } : {}), ...(!oneToOne && last?.length ? { people: [...last] } : {}) };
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

  return (
    <div className={autoFocus ? 'editor-inner recurring fresh' : 'editor-inner recurring'}>
      <div className="editor-bar">
        <span className="editor-bar-gap" />
        <span className="editor-actions">
          <span className="editor-meta">
            {entries.length} {entries.length === 1 ? 'meeting' : 'meetings'}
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
          placeholder="New recurring note"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              setFocusId(entries[0]?.id ?? null);
            }
          }}
        />
        {/* Everything you can do to the meeting, in one strip: who (a 1:1), when it repeats, its template, a new
            action, and a new note for the next meeting. */}
        <div className="meet-strip-row">
          <div className="meet-strip">
            {oneToOne && (
              <span className="seg-people">
                <ParticipantsChip
                  value={note.people ?? []}
                  data={data}
                  setData={setData}
                  label="With"
                  onChange={(people) => {
                    // A 1:1 with no name yet is named after its person.
                    const one = people.length === 1 && !note.title.trim() ? personFor(data.people, people[0]) : undefined;
                    onChange(one ? { people, title: `1:1 with ${one.name}` } : { people });
                  }}
                />
              </span>
            )}
            <ScheduleSeg note={note} onChange={setRepeats} />
            <TemplatePicker value={note.template} onChange={(t) => onChange({ template: t })} />
              <button type="button" className="seg go" title={target === today ? 'Start notes for today’s meeting' : `Start notes for ${dayLabel(target).toLowerCase()}’s meeting`} onClick={addEntry}>
              <Icon.Compose width={14} height={14} />
              {/* "Notes" for a meeting's day, so "a note" means a page in the Library. */}
              {target === today ? 'Start today’s notes' : `Start ${dayLabel(target).toLowerCase()}’s notes`}
            </button>
          </div>
        </div>
        {tags.length > 0 && (
          <div className="recur-bar">
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}

        {/* Open actions from earlier meetings (new ones are checklist lines in the notes: see actions.ts). */}
        {actions}
        <section className="meetings-sheet">
          <div className="entries">
            {visible.map((e, i) => (
              <EntryBlock
                key={e.id}
                entry={e}
                data={data}
                setData={setData}
                note={note}
                latest={i === 0}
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
            {!entries.length && <p className="empty small">No entries yet. Add one for {target === today ? 'today' : `${parseDay(target).toLocaleDateString('en-GB', { weekday: 'long' })}’s meeting`}.</p>}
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
  note,
  latest,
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
  note: Note;
  latest: boolean;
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
  const linked = useLinkedTodos(data, setData, entry.id);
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
  const month = day.toLocaleDateString('en-GB', { month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'short' });
  const full = day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const { main, outcome } = splitOutcome(entry.body);

  return (
    <section className={`entry${latest ? ' latest' : ''}${selected ? ' selected' : ''}`} onMouseDown={onSelect} onFocus={onSelect}>
      {/* The date down the left, like a diary: the weekday, the day large, the month; then Today or Upcoming. */}
      <div className="entry-side">
        <button
          type="button"
          className="entry-date"
          title={`${full}${selected ? '\nClick to change the date' : ''}`}
          aria-label={full}
          onMouseDown={(e) => {
            // The first click just picks the entry; once it's picked, the date opens the calendar.
            e.stopPropagation();
            wasSelected.current = selected;
            onSelect();
          }}
          onClick={() => wasSelected.current && setPicking((p) => !p)}
        >
          <span className="entry-weekday">{weekday}</span>
          <b>{day.getDate()}</b>
          <span className="entry-month">{month}</span>
        </button>
        {entry.date === todayKey() && <span className="entry-pill">Today</span>}
        {entry.date > todayKey() && <span className="entry-pill quiet">Upcoming</span>}
        {picking && <DatePicker value={entry.date} onPick={(d) => d && onChange({ date: d })} onClose={() => setPicking(false)} />}
        {/* Who was there (a 1:1 is always the same two of you, so it doesn't ask). */}
        {!oneToOne && (
          <span className={entry.people?.length ? 'entry-people' : 'entry-people empty'}>
            <ParticipantsChip value={entry.people ?? []} data={data} setData={setData} label="Who was there" onChange={(p) => onChange({ people: p.length ? p : undefined })} />
          </span>
        )}
      </div>
      <div className="entry-main">
        {/* Copy and delete float at the top right, over the text's margin, so the text starts level with the date. */}
        <header className="entry-head">
          <span className="entry-copy">
            <CopyMenu small make={(style) => entrySummary(data, note, entry, style)} />
            <NewBoardButton small owner={entry.id} setData={setData} />
          </span>
          <button type="button" className="icon-btn sm entry-delete" title="Delete entry" onClick={onDelete}>
            <Icon.Trash width={14} height={14} />
          </button>
        </header>
        <MarkdownEditor
          ref={ref}
          className="entry-body"
          label="Entry"
          value={main}
          placeholder="What came up this time? @ to mention someone"
          onChange={(b) => onChange({ body: joinOutcome(b, outcome) })}
          imagePrefix={`${note.title} ${entry.date}`}
          people={data.people}
          onAddPerson={addPersonNamed}
          todos={linked.todos}
        />
        {linked.popup}
        {/* What came of it, in a line: What I Did shows it under this meeting. Not for one that hasn't happened
            yet, unless it already has one. (Actions go in the note's Actions box, not here.) */}
        {(entry.date <= todayKey() || outcome) && <OutcomeLine value={outcome} data={data} onAddPerson={addPersonNamed} onChange={(o) => onChange({ body: joinOutcome(main, o) })} />}
        {/* Scratch pads saved into this meeting: small attachments, kept out of the notes until moved in. */}
        <ScratchAttachments owner={entry.id} data={data} setData={setData} onMoveIn={(t) => onChange({ body: joinOutcome(main.trim() ? `${main.trimEnd()}\n\n${t}` : t, outcome) })} />
      </div>
    </section>
  );
}

/** "Outcome · What came of it?": one line at the end of a meeting or a one-off note, shown in What I Did. */
export function OutcomeLine({ value, data, onChange, onAddPerson }: { value: string; data: Data; onChange: (o: string) => void; onAddPerson: (name: string) => string | null }) {
  return (
    <div className="outcome">
      <span className="outcome-label">Outcome</span>
      <MarkdownEditor className="outcome-body" label="Outcome" value={value} placeholder="What came of it?" onChange={onChange} people={data.people} onAddPerson={onAddPerson} />
    </div>
  );
}
