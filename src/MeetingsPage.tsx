/**
 * Meetings as a page of their own (a space setting: `meetingsPage`). Every meeting is a row: 1:1s, then regular
 * meetings, then one-time ones. Names are on the left, so they stay in sight while a note slides over the right
 * half of the page (NotesView draws that sheet). Each row says when it last met and how many of its actions are
 * still open, in the same columns in every section: name, when it last met, when it meets next, open actions, faces.
 */
import { useState } from 'react';
import { noteTag, personColor, personFor, recurringBadge, todayKey, todoTags, dayKey, type Data, type Note } from './store';
import { describeSchedule, scheduleOf, upcomingDates } from './schedule';
import { shortDate } from './noteHelpers';
import * as Icon from './icons';

type Props = {
  /** "Meetings", or a #tag's name. */
  title: string;
  data: Data;
  ones: Note[];
  groups: Note[];
  oneTime: Note[];
  openId: string | null;
  onOpen: (id: string) => void;
  /** A click on the page itself, not on a meeting: closes the note. */
  onBlank: () => void;
  onNewRegular: () => void;
  onNewOne: () => void;
};

const daysSince = (key: string) => Math.max(0, Math.round((new Date(`${todayKey()}T12:00`).getTime() - new Date(`${key}T12:00`).getTime()) / 86_400_000));
/** "Today", "Yesterday", "3 days ago", "2 weeks ago", then the date. */
const ago = (key: string) => {
  const d = daysSince(key);
  return d === 0 ? 'Today' : d === 1 ? 'Yesterday' : d < 7 ? `${d} days ago` : d < 35 ? `${Math.floor(d / 7)} ${d < 14 ? 'week' : 'weeks'} ago` : shortDate(key);
};
/** The next meeting on its schedule: its weekday within a week ("Tue"), else its date. */
const nextOf = (n: Note) => {
  const s = scheduleOf(n);
  const next = s && upcomingDates(s, 1)[0];
  if (!next) return '';
  const days = Math.round((new Date(`${next}T12:00`).getTime() - new Date(`${todayKey()}T12:00`).getTime()) / 86_400_000);
  return next === todayKey() ? 'Today' : days < 7 ? new Date(`${next}T12:00`).toLocaleDateString('en-GB', { weekday: 'short' }) : shortDate(next);
};
const lastKey = (n: Note) => n.entries?.find((e) => e.body.trim())?.date;

/** How many one-time meetings show before "Show N earlier". */
const SHOWN = 12;

export function MeetingsPage({ title, data, ones: allOnes, groups: allGroups, oneTime: allOnce, openId, onOpen, onBlank, onNewRegular, onNewOne }: Props) {
  // Find a meeting: by its name, or the name of anyone in it.
  const [find, setFind] = useState('');
  const [showAll, setShowAll] = useState(false);
  const q = find.trim().toLowerCase();
  const hit = (n: Note) =>
    !q || n.title.toLowerCase().includes(q) || (n.people ?? []).some((h) => personFor(data.people, h)?.name.toLowerCase().includes(q));
  const ones = allOnes.filter(hit);
  const groups = allGroups.filter(hit);
  const oneTime = allOnce.filter(hit);
  // Searching shows every match; otherwise the latest few, and the rest on asking.
  const onceShown = q || showAll ? oneTime : oneTime.slice(0, SHOWN);
  const openCount = (n: Note) => {
    const tag = noteTag(n);
    return tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)).length : 0;
  };
  const faces = (n: Note) => {
    const who = (n.people ?? []).map((h) => personFor(data.people, h)).filter((p) => !!p);
    return (
      who.length > 0 && (
        <span className="once-faces" title={who.map((p) => p.name).join(', ')}>
          {who.slice(0, 4).map((p) => (
            <i key={p.handle} style={{ background: personColor(p.handle) }} />
          ))}
          {who.length > 4 && <small>+{who.length - 4}</small>}
        </span>
      )
    );
  };
  const acts = (n: Note) => {
    const c = openCount(n);
    return c ? (
      <span className="mp-acts" title={`${c} open ${c === 1 ? 'action' : 'actions'}`}>
        <i />
        {c}
      </span>
    ) : (
      <span />
    );
  };

  /** A 1:1: its person, when you last met (red once it's over a week), when you meet next, open actions. */
  const oneRow = (n: Note) => {
    const badge = recurringBadge(n, data.people);
    const last = lastKey(n);
    const name = badge.person?.name ?? (n.title.trim().replace(/^1[:-]1\s+with\s+/i, '') || 'New 1:1');
    return (
      <button key={n.id} type="button" className={`mp-row${n.id === openId ? ' on' : ''}`} onClick={() => onOpen(n.id)}>
        <span className="mp-name">
          <span className="recur-face" style={{ background: badge.color }}>
            {badge.text}
          </span>
          {name}
        </span>
        <span className={`mp-q${last && daysSince(last) > 7 ? ' late' : ''}`}>{last ? ago(last) : 'Not yet'}</span>
        <span className="mp-q">{nextOf(n) && `Next ${nextOf(n)}`}</span>
        {acts(n)}
      </button>
    );
  };
  /** A regular meeting: its name, when it last met, when it repeats, open actions, who's in it. */
  const groupRow = (n: Note) => {
    const last = lastKey(n);
    const s = scheduleOf(n);
    return (
      <button key={n.id} type="button" className={`mp-row${n.id === openId ? ' on' : ''}`} onClick={() => onOpen(n.id)}>
        <span className="mp-name">{n.title.trim() || 'New meeting'}</span>
        <span className="mp-q">{last ? ago(last) : 'Not yet'}</span>
        <span className="mp-q">{s ? describeSchedule(s, false) : ''}</span>
        {acts(n)}
        {faces(n) || <span />}
      </button>
    );
  };
  /** A one-time meeting: its name, who was there, when. */
  const onceRow = (n: Note) => (
    <button key={n.id} type="button" className={`mp-row${n.id === openId ? ' on' : ''}`} onClick={() => onOpen(n.id)}>
      <span className="mp-name">{n.title.trim() || 'New meeting'}</span>
      <span className="mp-q">{ago(dayKey(new Date(n.createdAt)))}</span>
      <span />
      {acts(n)}
      {faces(n) || <span />}
    </button>
  );

  return (
    <div className="meet-page" onMouseDown={(e) => !(e.target as HTMLElement).closest('button') && onBlank()}>
      <header className="mp-top">
        <h2>{title}</h2>
        <label className="mp-find">
          <Icon.Search width={13} height={13} />
          <input type="search" placeholder="Find a meeting" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && find && (e.preventDefault(), setFind(''))} />
        </label>
        <button type="button" className="mac-btn" onClick={onNewRegular} title="A weekly sync, a 1:1…">
          <Icon.Plus width={13} height={13} />
          Regular meeting
        </button>
        <button type="button" className="mac-btn default" onClick={onNewOne}>
          <Icon.Compose width={13} height={13} />
          New meeting
        </button>
      </header>
      <div className="mp-scroll">
        {ones.length > 0 && (
          <section>
            <h3>1:1s</h3>
            {ones.map(oneRow)}
          </section>
        )}
        {groups.length > 0 && (
          <section>
            <h3>Regular</h3>
            {groups.map(groupRow)}
          </section>
        )}
        {oneTime.length > 0 && (
          <section>
            <h3>
              One-time <small>{oneTime.length}</small>
            </h3>
            {onceShown.map(onceRow)}
            {onceShown.length < oneTime.length && (
              <button type="button" className="mp-more" onClick={() => setShowAll(true)}>
                Show {oneTime.length - onceShown.length} earlier
              </button>
            )}
          </section>
        )}
        {q && !ones.length && !groups.length && !oneTime.length && <p className="mp-none">No meetings match “{find.trim()}”.</p>}
        {!q && !ones.length && !groups.length && !oneTime.length && (
          <button type="button" className="note-hint" onClick={onNewRegular}>
            For meetings and 1:1s: one note with a dated entry each time.
          </button>
        )}
      </div>
    </div>
  );
}

