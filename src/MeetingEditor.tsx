/** A recurring note (a meeting): a title, then dated entries, newest first, each with its outcome. */
import { useCallback, useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { NoteTools } from './NoteTools';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { useLinkedTodos } from './LinkedTodoTools';
import { ParticipantsChip } from './People';
import { DatePicker } from './DatePicker';
import * as Icon from './icons';
import { dayLabel, parseDay, personFor, todayKey, type Data, type Entry, type Note } from './store';
import { copyForTeams, entrySummary } from './summary';
import { ScheduleSeg } from './ScheduleControl';
import { describeSchedule, meetingDates, parseRepeats, scheduleOf, upcomingDates } from './schedule';
import { joinActions, joinOutcome, splitActions, splitOutcome } from './outcome';
import { newEntry, untouched } from './noteHelpers';
import { CopyMenu, useAddPerson } from './NoteControls';
import { ContextMenu } from './ContextMenu';
import { useOfferUndo } from './Undo';
import { NewBoardButton, ScratchAttachments } from './ScratchAttachments';
import { noteDir } from './fileLinks';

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
  const inner = useRef<HTMLDivElement>(null);
  const innerEl = useCallback(() => inner.current, []);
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
  const [menuAt, setMenuAt] = useState<{ x: number; y: number } | null>(null);
  const notice = useOfferUndo();

  const sorted = (next: Entry[]) => [...next].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const setEntries = (next: Entry[]) => onChange({ entries: sorted(next) });
  // With a schedule, a new entry is for the next meeting not yet written up (today's, if it's today).
  const schedule = scheduleOf(note);
  const target =
    (schedule &&
      meetingDates(schedule, today, 8).find((d) => {
        const e = entries.find((x) => x.date === d);
        return !e || untouched(e);
      })) ||
    today;
  const setRepeats = (repeats: string | undefined) => {
    // A new note's blank first entry, dated today when today isn't a meeting: moved to the first meeting.
    const s = parseRepeats(repeats);
    const first = s ? upcomingDates(s, 1)[0] : undefined;
    const move = first && first !== today && !entries.some((e) => e.date === first) ? entries.find((e) => e.date === today && untouched(e)) : undefined;
    onChange({ repeats, ...(move ? { entries: sorted(entries.map((e) => (e === move ? { ...e, date: first! } : e))) } : {}) });
  };
  const addEntry = () => {
    // That meeting's entry already started and empty: go to it rather than adding another.
    const existing = entries.find((e) => e.date === target && untouched(e));
    if (existing) return setFocusId(existing.id);
    // Who's here starts as whoever was there last time (people change, so not the note's own list).
    // A 1:1 is always the same two of you, so its entries stay without people.
    const last = entries.find((x) => x.people?.length)?.people ?? note.people;
    const e = { ...newEntry(), date: target, ...(!oneToOne && last?.length ? { people: [...last] } : {}) };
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
    <div ref={inner} className={autoFocus ? 'editor-inner recurring fresh with-tools' : 'editor-inner recurring with-tools'}>
      {/* The bar: the one thing you do most, + New (an entry for today's meeting), at the top right; the meeting's settings behind the
          sliders; the rest under ···. The title says what the meeting is, so nothing up here repeats it. */}
      <div className="editor-bar">
        <span className="editor-bar-gap" />
        <span className="editor-actions">
          <MeetingSettings
            note={note}
            data={data}
            setData={setData}
            oneToOne={oneToOne}
            onPeople={(people) => {
              // A 1:1 with no name yet is named after its person.
              const one = people.length === 1 && !note.title.trim() ? personFor(data.people, people[0]) : undefined;
              onChange(one ? { people, title: one.name } : { people });
            }}
            onRepeats={setRepeats}
          />
          <button
            type="button"
            className={`icon-btn${menuAt ? ' on' : ''}`}
            title="More"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMenuAt({ x: r.left, y: r.bottom + 4 });
            }}
          >
            <Icon.More />
          </button>
          {menuAt && (
            <ContextMenu
              at={menuAt}
              onClose={() => setMenuAt(null)}
              items={[
                ...(entries[0]
                  ? [
                      {
                        label: 'Copy the latest for Teams',
                        icon: <Icon.Copy width={15} height={15} />,
                        run: async () => notice((await copyForTeams(entrySummary(data, note, entries[0], 'markdown'), entrySummary(data, note, entries[0], 'plain'))) ? 'Copied for Teams' : 'Couldn’t copy'),
                      },
                      { kind: 'sep' as const },
                    ]
                  : []),
                { label: 'Delete meeting…', icon: <Icon.Trash width={15} height={15} />, danger: true, run: onDelete },
              ]}
            />
          )}
          <button type="button" className="mac-btn default add-entry" title={target === today ? 'Add an entry for today’s meeting' : `Add an entry for ${dayLabel(target).toLowerCase()}’s meeting`} onClick={addEntry}>
            <Icon.Plus width={13} height={13} />
            New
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
      {/* The tools down the right: they act on the entry you're writing in; find and the outline cover every entry. */}
      <NoteTools root={innerEl} />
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
  selected,
  onSelect,
  oneToOne,
  onChange,
  onDelete,
}: {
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
  const actionsRef = useRef<MarkdownEditorHandle>(null);
  /** Where the cursor goes in Actions after "+ Add action", once the field is showing. */
  const [adding, setAdding] = useState<number | null>(null);
  useEffect(() => {
    if (adding === null) return;
    actionsRef.current?.focus(adding);
    setAdding(null);
  }, [adding]);
  const [picking, setPicking] = useState(false);
  const linked = useLinkedTodos(data, setData, entry.id);
  const wasSelected = useRef(false);
  useEffect(() => {
    if (!selected) setPicking(false);
  }, [selected]);
  useEffect(() => {
    if (focus) ref.current?.focus();
  }, [focus]);
  // "Sat / 5 / Dec" down the left, like a diary (the year only when it isn't this year).
  const day = new Date(`${entry.date}T12:00`);
  const thisYear = day.getFullYear() === new Date().getFullYear();
  const month = day.toLocaleDateString('en-GB', { month: 'short', ...(thisYear ? {} : { year: 'numeric' }) });
  const weekday = day.toLocaleDateString('en-GB', { weekday: 'short' });
  const full = day.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const { main, outcome } = splitOutcome(entry.body);
  const { notes, actions } = splitActions(main);
  const put = (n: string, a: string, o: string) => onChange({ body: joinOutcome(joinActions(n, a), o) });
  /** "+ Add action": a new box at the end of the actions, with the cursor in it. */
  const addAction = () => {
    const v = actionsRef.current?.view();
    if (!v) return;
    const doc = v.state.doc.toString();
    const last = doc.split('\n').pop() ?? '';
    // An empty box already at the end: just go to it. Otherwise a new one on a line of its own.
    const insert = !doc.trim() ? '- [ ] ' : /^\s*[-*+] \[[ xX]\]\s*$/.test(last) ? '' : `${last ? '\n' : ''}- [ ] `;
    const from = doc.trim() ? doc.length : 0;
    const at = from + insert.length;
    v.dispatch({ changes: { from, to: doc.length, insert }, selection: { anchor: at } });
    // The field is hidden while it's empty, so it takes the cursor once it's on screen (the effect below).
    setAdding(at);
  };

  return (
    <section className={`entry${latest ? ' latest' : ''}${selected ? ' selected' : ''}`} onMouseDown={onSelect} onFocus={onSelect}>
      {/* The date down the left margin, like a diary: the weekday, the day large, the month. Who was there sits under it. */}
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
          value={notes}
          placeholder="What came up this time? @ to mention someone"
          onChange={(b) => put(b, actions, outcome)}
          imagePrefix={`${note.title} ${entry.date}`}
          fileDir={noteDir(note, [])}
          people={data.people}
          onAddPerson={addPersonNamed}
          todos={linked.todos}
        />
        {linked.popup}
        {/* The entry's two fields, in one panel at its foot: what's to be done (each a to-do, also in To-Dos) and
            what came of it (shown in What I Did). Outcome waits until the meeting has happened, unless it has one. */}
        <div className="entry-fields">
          <div className="ef-row">
            <span className="ef-label">Actions</span>
            <div className="ef-body">
              <MarkdownEditor
                ref={actionsRef}
                className={`entry-body ef-actions${actions.trim() || adding !== null ? '' : ' empty'}`}
                label="Actions"
                value={actions}
                onChange={(a) => put(notes, a, outcome)}
                imagePrefix={`${note.title} ${entry.date}`}
                people={data.people}
                onAddPerson={addPersonNamed}
                todos={linked.todos}
              />
              <button type="button" className="ef-add" onClick={addAction}>
                <Icon.Plus width={12} height={12} />
                Add action
              </button>
            </div>
          </div>
          {(entry.date <= todayKey() || outcome) && (
            <div className="ef-row">
              <span className="ef-label">Outcome</span>
              <div className="ef-body">
                <MarkdownEditor className="outcome-body" label="Outcome" value={outcome} placeholder="What came of it?" onChange={(o) => put(notes, actions, o)} people={data.people} onAddPerson={addPersonNamed} />
              </div>
            </div>
          )}
        </div>
        {/* Scratch pads saved into this meeting: small attachments, kept out of the notes until moved in. */}
        <ScratchAttachments owner={entry.id} data={data} setData={setData} onMoveIn={(t) => put(notes.trim() ? `${notes.trimEnd()}\n\n${t}` : t, actions, outcome)} />
      </div>
    </section>
  );
}

/** The sliders in a meeting's bar: who it's with (a 1:1) and when it repeats, in one small popover. */
function MeetingSettings({
  note,
  data,
  setData,
  oneToOne,
  onPeople,
  onRepeats,
}: {
  note: Note;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  oneToOne: boolean;
  onPeople: (people: string[]) => void;
  onRepeats: (repeats: string | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    // Anywhere else closes it, but not the pickers it opens.
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!box.current?.contains(t) && !t.closest?.('.people-pop, .sched-pop, .ctx')) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  const schedule = scheduleOf(note);
  const about = [schedule ? `Repeats ${describeSchedule(schedule).toLowerCase()}` : 'Doesn’t repeat', oneToOne && note.people?.length ? `with ${personFor(data.people, note.people[0])?.name ?? note.people[0]}` : ''].filter(Boolean).join(' · ');
  return (
    <span className="meet-settings" ref={box}>
      <button type="button" className={`icon-btn${open ? ' on' : ''}`} title={about} aria-label="Meeting settings" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <Icon.Sliders />
      </button>
      {open && (
        <div className="meet-settings-pop" role="dialog" aria-label="Meeting settings">
          {oneToOne && (
            <div className="ms-row">
              <span className="ms-label">With</span>
              <span className="seg-people">
                <ParticipantsChip value={note.people ?? []} data={data} setData={setData} label="With" onChange={onPeople} />
              </span>
            </div>
          )}
          <div className="ms-row">
            <span className="ms-label">Repeats</span>
            <ScheduleSeg note={note} onChange={onRepeats} />
          </div>
        </div>
      )}
    </span>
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
