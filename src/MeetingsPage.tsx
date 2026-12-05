/**
 * Meetings as a page of their own (a space setting: `meetingsPage`). Every meeting is a row: 1:1s, then regular
 * meetings, then one-time ones (grouped by when they were), each just its name. Made to scan: no faces, and every
 * heading and every name starts on one line down the page. (Find a meeting still matches who's in it.) A meeting is
 * always open beside the list: the list keeps the left 30% and the meeting fills the rest (NotesView draws it). With
 * no meetings yet, the list sits in the middle of the page.
 */
import { Fragment, useState } from 'react';
import { personFor, recurringBadge, type Data, type Note } from './store';
import * as Icon from './icons';
import { whenGroup } from './noteHelpers';

type Props = {
  /** "Meetings", or a #tag's name. */
  title: string;
  data: Data;
  ones: Note[];
  groups: Note[];
  oneTime: Note[];
  openId: string | null;
  onOpen: (id: string) => void;
  onNewRegular: () => void;
  onNewOne: () => void;
};

/** How many one-time meetings show before "Show N earlier". */
const SHOWN = 12;

export function MeetingsPage({ title, data, ones: allOnes, groups: allGroups, oneTime: allOnce, openId, onOpen, onNewRegular, onNewOne }: Props) {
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
  /** A meeting's row: just its name. */
  const row = (n: Note, name: string) => (
    <button key={n.id} type="button" className={`mp-row${n.id === openId ? ' on' : ''}`} onClick={() => onOpen(n.id)}>
      <span className="mp-name">{name}</span>
    </button>
  );
  /** A 1:1: its person's name. */
  const oneRow = (n: Note) => row(n, recurringBadge(n, data.people).person?.name ?? (n.title.trim().replace(/^1[:-]1\s+with\s+/i, '') || 'New 1:1'));
  /** A regular or one-time meeting: its name. */
  const plainRow = (n: Note) => row(n, n.title.trim() || 'New meeting');

  return (
    <div className="meet-page">
      <header className="mp-head">
        <div className="mp-top mp-col">
        <h2>{title}</h2>
        <label className="mp-find">
          <Icon.Search width={13} height={13} />
          <input type="search" placeholder="Find a meeting" value={find} onChange={(e) => setFind(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && find && (e.preventDefault(), setFind(''))} />
        </label>
        <button type="button" className="mac-btn" onClick={onNewRegular} title="New regular meeting: a weekly sync, a 1:1…">
          <Icon.Plus width={13} height={13} />
          <span className="mp-btn-label">Regular meeting</span>
        </button>
        <button type="button" className="mac-btn default" onClick={onNewOne} title="New one-time meeting">
          <Icon.Compose width={13} height={13} />
          <span className="mp-btn-label">New meeting</span>
        </button>
        </div>
      </header>
      <div className="mp-scroll">
        <div className="mp-col">
        {ones.length > 0 && (
          <section>
            <h3>
              <Icon.Person width={16} height={16} />
              1:1s
            </h3>
            {ones.map(oneRow)}
          </section>
        )}
        {groups.length > 0 && (
          <section>
            <h3>
              <Icon.Repeat width={16} height={16} />
              Regular
            </h3>
            {groups.map(plainRow)}
          </section>
        )}
        {oneTime.length > 0 && (
          <section>
            <h3>
              <Icon.Calendar width={16} height={16} />
              One-time <small>{oneTime.length}</small>
            </h3>
            {onceShown.map((n, i) => {
              const when = whenGroup(n.createdAt);
              const first = i === 0 || whenGroup(onceShown[i - 1].createdAt) !== when;
              return (
                <Fragment key={n.id}>
                  {first && <h4 className="mp-when">{when}</h4>}
                  {plainRow(n)}
                </Fragment>
              );
            })}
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

