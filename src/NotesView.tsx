import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { inNotes } from './folders';
import { PaneDivider } from './PaneDivider';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { ago, dayLabel, recurringBadge, noteTag, restore, retag, slugTag, tagStyle, tagsOf, todayKey, trashEntry, trashNote, uid, type Data, type Entry, type Note } from './store';
import { firstImage, IMAGE_MD, NoteThumb } from './NoteImage';
import { fillTemplate, templateById } from './templates';
import { withoutMarkers } from './actions';
import { formatRepeats, upcomingDates } from './schedule';
import { NewMeeting, type NewMeetingChoice } from './NewMeeting';
import { isBlank, isOneToOne, isRecurring, newEntry, shortDate, sourceOf, untouched } from './noteHelpers';
import { NoteEditor } from './NoteEditor';
import { RecurringEditor } from './MeetingEditor';
import { NoteActions } from './NoteControls';
import { moveNote } from './PagesView';

type Props = { tag?: string; data: Data; setData: Dispatch<SetStateAction<Data>> };


/** How long since a day ("2026-11-10"): "today", "3d" under a week, then whole weeks ("2w"). Late once it's over a week. */
const sinceLast = (key: string) => {
  const days = Math.max(0, Math.floor((Date.now() - new Date(`${key}T12:00`).getTime()) / 86_400_000));
  return { text: days === 0 ? 'today' : days < 7 ? `${days}d` : `${Math.floor(days / 7)}w`, late: days > 7 };
};

export function NotesView({ tag, data, setData }: Props) {
  // Meetings: everything but the notes in Notes' collections (one whose collection has gone counts as a meeting).
  const cols = data.collections ?? [];
  // A #tag's view shows both: what's tagged, wherever it lives.
  const matching = data.notes.filter((n) => (tag ? tagsOf(n).includes(tag) : !inNotes(cols, n.collection)));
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

  // A new regular meeting is set up a step at a time (NewMeeting); a one-off note just starts.
  const [settingUp, setSettingUp] = useState(false);
  const createMeeting = (c: NewMeetingChoice) => {
    setSettingUp(false);
    const now = Date.now();
    const t = templateById(c.template);
    const repeats = c.schedule ? formatRepeats(c.schedule) : undefined;
    // Its first entry: for the first meeting on its schedule, else today.
    const date = c.schedule ? upcomingDates(c.schedule, 1)[0] : todayKey();
    const n: Note = {
      id: uid(),
      title: c.title,
      body: '',
      createdAt: now,
      updatedAt: now,
      entries: [{ ...newEntry(tag), date, ...(t ? { body: fillTemplate(t).text } : {}) }],
      ...(slugTag(c.title) ? { actionTag: slugTag(c.title) } : {}),
      ...(c.people.length ? { people: c.people } : {}),
      ...(repeats ? { repeats } : {}),
      ...(c.template ? { template: c.template } : {}),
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
    const source = withoutMarkers(latest ? latest.body : n.body);
    const from = isRecurring(n) ? undefined : sourceOf(n.body);
    // A clipped page's "Source: …" line is said by the line under the title, so the preview skips it.
    const text = (from ? source.replace(/^\s*\**(?:source|from|via)\**\s*:.*$/im, '') : source).replace(IMAGE_MD, '').replace(/\s+/g, ' ').trim();
    const picture = firstImage(source);
    const tag = from || isRecurring(n) ? undefined : tagsOf(n)[0];
    return (
      <button key={n.id} type="button" className={`note-card${picture ? ' has-thumb' : ''}${n.id === openId ? ' on' : ''}${n.id === fresh ? ' fresh' : ''}`} onClick={() => select(n.id)}>
        <span className="note-card-main">
          <span className="note-card-title">
            {isRecurring(n) && <Icon.Repeat width={13} height={13} className="c-purple" />}
            {n.title.trim() || (isRecurring(n) ? 'New recurring note' : 'New note')}
          </span>
          <span className="note-card-date">
            {isRecurring(n) ? (
              <>
                {n.entries!.length} {n.entries!.length === 1 ? 'entry' : 'entries'}
                {latest && ` · last ${dayLabel(latest.date, true)}`}
              </>
            ) : (
              ago(n.updatedAt)
            )}
            {from && (
              <span className="note-card-from" title={`Clipped from ${from}`}>
                <Icon.Link width={10} height={10} />
                {from}
              </span>
            )}
            {tag && (
              <span className="note-card-tag" style={tagStyle(tag)}>
                #{tag}
              </span>
            )}
          </span>
          <span className="note-card-snippet">{text || (picture ? '' : 'No additional text')}</span>
        </span>
        {picture && <NoteThumb src={picture} />}
      </button>
    );
  };

  /** A recurring note as a row: a face (a 1:1's person; a group meeting gets a crowd icon), its name, and the date
   *  you last wrote it up. Only the date, never "today" or "next": it isn't tied to a calendar, and meetings move. */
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
        className={n.id === openId ? 'recur-row on' : 'recur-row'}
        title={`${label}\n${count} ${count === 1 ? 'entry' : 'entries'}${latest ? ` · last ${shortDate(latest.date, true)}` : ''}`}
        onClick={() => select(n.id)}
      >
        {one ? (
          <span className="recur-face" style={{ background: badge.color }}>
            {badge.text}
          </span>
        ) : (
          <span className="recur-face crowd">
            <Icon.People width={13} height={13} />
          </span>
        )}
        {one ? (
          // 1:1s one to a row: the full name, and how long since the last note, in red once it's over a week.
          <>
            <span className="recur-name">{name}</span>
            {latest && <span className={sinceLast(latest.date).late ? 'recur-since late' : 'recur-since'}>{sinceLast(latest.date).text}</span>}
          </>
        ) : (
          <>
            <span className="recur-name">{name}</span>
            {latest && <span className="recur-when">{shortDate(latest.date)}</span>}
          </>
        )}
      </button>
    );
  };
  const ones = recurring.filter(isOneToOne);
  const groups = recurring.filter((n) => !isOneToOne(n));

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
          <div className="note-group">
            <span>Recurring</span>
            <button type="button" className="icon-btn sm" title="New regular meeting (a weekly sync, a 1:1…)" onClick={() => create(true)}>
              <Icon.Plus width={14} height={14} />
            </button>
          </div>
          {ones.length > 0 && (
            <>
              {groups.length > 0 && <div className="recur-sub">1:1s</div>}
              <div className="recur-list ones">{ones.map(row)}</div>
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
              <span>One-time</span>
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
        )}
      </div>
    </div>
  );
}
