import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { inNotes } from './folders';
import { PaneDivider } from './PaneDivider';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { dayKey, dayLabel, personColor, personFor, recurringBadge, noteTag, restore, retag, slugTag, tagsOf, todayKey, trashEntry, trashNote, uid, type Data, type Entry, type Note } from './store';
import { formatRepeats, upcomingDates } from './schedule';
import { NewMeeting, type NewMeetingChoice } from './NewMeeting';
import { isBlank, isOneToOne, isRecurring, newEntry, shortDate, untouched } from './noteHelpers';
import { NoteEditor } from './NoteEditor';
import { RecurringEditor } from './MeetingEditor';
import { NoteActions } from './NoteControls';
import { moveNote } from './PagesView';
import { MeetingsPage } from './MeetingsPage';

type Props = { tag?: string; data: Data; setData: Dispatch<SetStateAction<Data>> };


/** How long since a day ("2026-11-10"): "today", "3d" under a week, then whole weeks ("2w"). Late once it's over a week. */
const sinceLast = (key: string) => {
  const days = Math.max(0, Math.floor((Date.now() - new Date(`${key}T12:00`).getTime()) / 86_400_000));
  return { text: days === 0 ? 'today' : days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`, late: days > 7 };
};

/** When a one-time meeting was: "Today", "2 days ago", "1 week ago", then its date ("9 Nov"). */
const whenWas = (t: number) => {
  const key = dayKey(new Date(t));
  const days = Math.max(0, Math.round((new Date(`${todayKey()}T12:00`).getTime() - new Date(`${key}T12:00`).getTime()) / 86_400_000));
  return days === 0 ? 'Today' : days === 1 ? '1 day ago' : days < 7 ? `${days} days ago` : days === 7 ? '1 week ago' : shortDate(key);
};

export function NotesView({ tag, data, setData }: Props) {
  // Meetings: everything but the notes in Notes' collections (one whose collection has gone counts as a meeting).
  const cols = data.collections ?? [];
  // A #tag's view shows both: what's tagged, wherever it lives.
  const matching = data.notes.filter((n) => (tag ? tagsOf(n).includes(tag) : !inNotes(cols, n.collection)));
  // Recurring notes: the one you last wrote an entry for first. One-time meetings: the latest first.
  const lastEntry = (n: Note) => n.entries?.find((e) => e.body.trim())?.date ?? '';
  const recurring = matching.filter(isRecurring).sort((a, b) => lastEntry(b).localeCompare(lastEntry(a)) || b.updatedAt - a.updatedAt);
  const oneTime = matching.filter((n) => !isRecurring(n)).sort((a, b) => b.createdAt - a.createdAt);
  // Meetings as a page (a space setting): nothing is open until you pick a meeting, and its note slides over the page.
  const asPage = !!data.space?.meetingsPage;
  const [openId, setOpenId] = useState<string | null>(asPage ? null : ((recurring[0] ?? oneTime[0])?.id ?? null));
  const [closing, setClosing] = useState(false);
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
      else if (open.entries?.some((e) => untouched(e)))
        setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === open.id ? { ...n, entries: n.entries!.filter((e) => !untouched(e)) } : n)) }));
    }
    setOpenId(id);
  };

  // A new regular meeting is set up a step at a time (NewMeeting); a one-off note just starts.
  const [settingUp, setSettingUp] = useState(false);
  const createMeeting = (c: NewMeetingChoice) => {
    setSettingUp(false);
    const now = Date.now();
    const repeats = c.schedule ? formatRepeats(c.schedule) : undefined;
    // Its first entry: for the first meeting on its schedule, else today.
    const date = c.schedule ? upcomingDates(c.schedule, 1)[0] : todayKey();
    const n: Note = {
      id: uid(),
      title: c.title,
      body: '',
      createdAt: now,
      updatedAt: now,
      entries: [{ ...newEntry(tag), date }],
      ...(slugTag(c.title) ? { actionTag: slugTag(c.title) } : {}),
      ...(c.people.length ? { people: c.people } : {}),
      ...(repeats ? { repeats } : {}),
    };
    setData((d) => ({ ...d, notes: [...d.notes, n] }));
    select(n.id);
    // Straight into that first entry.
    setTimeout(() => window.dispatchEvent(new CustomEvent('jot:new-entry', { detail: n.id })), 60);
  };

  const create = (recur: boolean) => {
    if (recur) return setSettingUp(true);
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
    if (!entry.body.trim()) {
      setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entry.id) } : n)) }));
      return;
    }
    setData((d) => trashEntry(d, noteId, entry.id));
    offerUndo(`Moved the ${dayLabel(entry.date, true)} entry to Trash`, () => setData((d) => restore(d, entry.id)));
  };

  /** A recurring note as a row. A 1:1: its person's face and name, and how long since the last note. Any other
   *  regular meeting: just its name (the heading says what it is). */
  const row = (n: Note) => {
    const badge = recurringBadge(n, data.people);
    const latest = n.entries?.find((e) => e.body.trim()) ?? n.entries?.[0];
    const label = n.title.trim() || 'New recurring note';
    const one = isOneToOne(n);
    const name = one && badge.person ? badge.person.name : one ? label.replace(/^1[:-]1\s+with\s+/i, '') : label;
    const count = n.entries!.length;
    return (
      <button
        key={n.id}
        type="button"
        className={`${n.id === openId ? 'recur-row on' : 'recur-row'}${one ? '' : ' plain'}`}
        title={`${label}\n${count} ${count === 1 ? 'entry' : 'entries'}${latest ? ` · last ${shortDate(latest.date, true)}` : ''}`}
        onClick={() => select(n.id)}
      >
        {one && (
          <span className="recur-face" style={{ background: badge.color }}>
            {badge.text}
          </span>
        )}
        <span className="recur-name">{name}</span>
        {/* 1:1s: how long since the last note, in red once it's over a week. */}
        {one && latest && <span className={sinceLast(latest.date).late ? 'recur-since late' : 'recur-since'}>{sinceLast(latest.date).text}</span>}
      </button>
    );
  };
  /** A one-time meeting in one line: its name, who was there (small faces), and when. */
  const oneRow = (n: Note) => {
    const who = (n.people ?? []).map((h) => personFor(data.people, h)).filter((p) => !!p);
    return (
      <button key={n.id} type="button" className={`${n.id === openId ? 'recur-row on' : 'recur-row'} plain once${n.id === fresh ? ' fresh' : ''}`} title={n.title.trim() || 'New meeting'} onClick={() => select(n.id)}>
        <span className="recur-name">{n.title.trim() || 'New meeting'}</span>
        {who.length > 0 && (
          <span className="once-faces" title={who.map((p) => p.name).join(', ')}>
            {who.slice(0, 3).map((p) => (
              <i key={p.handle} style={{ background: personColor(p.handle) }} />
            ))}
            {who.length > 3 && <small>+{who.length - 3}</small>}
          </span>
        )}
        <span className="recur-when">{whenWas(n.createdAt)}</span>
      </button>
    );
  };
  const editor = open && isRecurring(open) ? (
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
            page={inNotes(cols, open.collection)}
            onMove={(to) => moveNote(setData, open.id, to)}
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
            <p>Select a meeting, or start a new one.</p>
            <div className="editor-empty-actions">
              <button type="button" className="btn" onClick={() => create(false)}>
                New Meeting
              </button>
              <button type="button" className="btn secondary" onClick={() => create(true)}>
                New Recurring Meeting
              </button>
            </div>
          </div>
        );
  const ones = recurring.filter(isOneToOne);
  const groups = recurring.filter((n) => !isOneToOne(n));

  // The note slides away, then closes (and an empty one is thrown away, as when you pick another).
  const close = () => {
    if (!open || closing) return;
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      select(null);
    }, 180);
  };
  // Esc slides the note away, wherever the cursor is in it. It's caught before anything else sees it (so nothing in
  // the note can swallow it), and left alone only while something on top uses Esc itself: a menu, a picker, the
  // editor's suggestions, or a field (finding, a to-do being renamed) that Esc clears or cancels first. The note's title isn't one.
  const closeRef = useRef(close);
  closeRef.current = close;
  useEffect(() => {
    if (!asPage || !openId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector('[role="dialog"], [role="menu"], .cm-tooltip-autocomplete, .lightbox')) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, select') && !t.classList.contains('note-title')) return;
      e.preventDefault();
      closeRef.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [asPage, openId]);
  if (asPage)
    return (
      <div className={`notes paged${open && !closing ? ' open' : ''}`}>
        {settingUp && <NewMeeting data={data} setData={setData} onCreate={createMeeting} onClose={() => setSettingUp(false)} />}
        <MeetingsPage title={tag ? `#${tag}` : 'Meetings'} data={data} ones={ones} groups={groups} oneTime={oneTime} openId={openId} onOpen={select} onBlank={close} onNewRegular={() => create(true)} onNewOne={() => create(false)} />
        {open && (
          <div className={`meet-sheet${closing ? ' closing' : ''}`}>
            <button type="button" className="icon-btn meet-sheet-close" title="Close" aria-label="Close" onClick={close}>
              ×
            </button>
            <div className="editor">{editor}</div>
          </div>
        )}
      </div>
    );

  return (
    <div className="notes">
      {settingUp && <NewMeeting data={data} setData={setData} onCreate={createMeeting} onClose={() => setSettingUp(false)} />}
      <div className="note-list">
        <header className="note-list-head">
          <h2>{tag ? `#${tag}` : 'Meetings'}</h2>
          <button type="button" className="icon-btn" title="New one-time note" onClick={() => create(false)}>
            <Icon.Compose />
          </button>
        </header>
        <div className="note-list-scroll">
          {/* 1:1s, then regular meetings, then one-time ones. "+" for a new regular meeting sits on the first heading. */}
          {(() => {
            const plus = (
              <button type="button" className="icon-btn sm" title="New regular meeting (a weekly sync, a 1:1…)" onClick={() => create(true)}>
                <Icon.Plus width={14} height={14} />
              </button>
            );
            return (
              <>
                {ones.length > 0 && (
                  <>
                    <div className="note-group">
                      <span>1:1s</span>
                      {plus}
                    </div>
                    <div className="recur-list ones">{ones.map(row)}</div>
                  </>
                )}
                {(groups.length > 0 || !ones.length) && (
                  <div className="note-group">
                    <span>Regular</span>
                    {!ones.length && plus}
                  </div>
                )}
                {groups.length > 0 && <div className="recur-list">{groups.map(row)}</div>}
              </>
            );
          })()}
          {!recurring.length && (
            <button type="button" className="note-hint" onClick={() => create(true)}>
              For meetings and 1:1s: one note with a dated entry each time.
            </button>
          )}
          {oneTime.length > 0 && (
            <>
              <div className="note-group">
                <span>One-time</span>
              </div>
              <div className="recur-list">{oneTime.map(oneRow)}</div>
            </>
          )}
        </div>
      </div>
      <PaneDivider kind="list" />

      <div className="editor">{editor}</div>
    </div>
  );
}
