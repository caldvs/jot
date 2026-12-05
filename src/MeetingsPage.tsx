/**
 * Meetings as a page of their own (a space setting: `meetingsPage`). Every meeting is a row: 1:1s, then regular
 * meetings, then one-time ones, each just its name and who's in it. The list sits in a column in the middle of the
 * page; when a note slides over the right of the page (NotesView draws that sheet), the column moves over to the
 * left and narrows, so every name stays in sight beside the note.
 */
import { useState, type ReactNode } from 'react';
import { initials, personColor, personFor, recurringBadge, type Data, type Note } from './store';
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
  /** Who's in it: a face each, side by side with their initials (five, then "+2"). */
  const faces = (n: Note) => {
    const who = (n.people ?? []).map((h) => personFor(data.people, h)).filter((p) => !!p);
    return (
      who.length > 0 && (
        <span className="mp-faces">
          {who.slice(0, 5).map((p) => (
            <i key={p.handle} title={p.name} style={{ background: personColor(p.handle) }}>
              {initials(p.name)}
            </i>
          ))}
          {who.length > 5 && <small title={who.slice(5).map((p) => p.name).join(', ')}>+{who.length - 5}</small>}
        </span>
      )
    );
  };
  /** `who`: show its faces (not for a 1:1, whose face is beside the name). */
  const row = (n: Note, name: ReactNode, who = true) => (
    <button key={n.id} type="button" className={`mp-row${n.id === openId ? ' on' : ''}`} onClick={() => onOpen(n.id)}>
      <span className="mp-name">{name}</span>
      {who && faces(n)}
    </button>
  );
  /** A 1:1: its person's face and name. */
  const oneRow = (n: Note) => {
    const badge = recurringBadge(n, data.people);
    const name = badge.person?.name ?? (n.title.trim().replace(/^1[:-]1\s+with\s+/i, '') || 'New 1:1');
    return row(
      n,
      <>
        <span className="recur-face" style={{ background: badge.color }}>
          {badge.text}
        </span>
        {name}
      </>,
      false,
    );
  };
  /** A regular or one-time meeting: its name, and who's in it. */
  const plainRow = (n: Note) => row(n, n.title.trim() || 'New meeting');

  return (
    <div className="meet-page" onMouseDown={(e) => !(e.target as HTMLElement).closest('button') && onBlank()}>
      <header className="mp-head">
        <div className="mp-top mp-col">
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
        </div>
      </header>
      <div className="mp-scroll">
        <div className="mp-col">
        {ones.length > 0 && (
          <section>
            <h3>1:1s</h3>
            {ones.map(oneRow)}
          </section>
        )}
        {groups.length > 0 && (
          <section>
            <h3>Regular</h3>
            {groups.map(plainRow)}
          </section>
        )}
        {oneTime.length > 0 && (
          <section>
            <h3>
              One-time <small>{oneTime.length}</small>
            </h3>
            {onceShown.map(plainRow)}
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
    </div>
  );
}

