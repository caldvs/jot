/**
 * Today: the meetings you have today (and the next few days), the to-dos due today or overdue,
 * and what you've done and written so far today.
 *
 * Jot isn't tied to a calendar, so a meeting counts as today's when it has an entry dated today, or
 * when it's regular enough to tell: the last few meetings came at a steady pace (weekly, fortnightly…)
 * and the next one at that pace falls today.
 */
import type { Dispatch, SetStateAction } from 'react';
import * as Icon from './icons';
import { personColor } from './People';
import { addDays, dayKey, initials, noteTag, parseDay, personFor, recurringBadge, todayKey, todoTags, type Data, type Note } from './store';
import { regularsOf } from './regulars';
import { TodosView } from './TodosView';

const DAY = 864e5;
const daysBetween = (a: string, b: string) => Math.round((parseDay(b).getTime() - parseDay(a).getTime()) / DAY);
const plus = (k: string, n: number) => {
  const d = parseDay(k);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

export type NextMeeting = { date: string; planned: boolean; every?: number };

/** When a recurring note's next meeting is: an entry already dated today or later, else a guess from its pace. */
export function nextMeeting(n: Note, today = todayKey()): NextMeeting | null {
  const entries = n.entries ?? [];
  const ahead = entries.filter((e) => e.date >= today).map((e) => e.date).sort()[0];
  if (ahead) return { date: ahead, planned: true };
  const dates = [...new Set(entries.filter((e) => e.body.trim()).map((e) => e.date))].sort().slice(-5);
  if (dates.length < 2) return null;
  const gaps = dates.slice(1).map((d, i) => daysBetween(dates[i], d));
  const every = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  // Weekly to monthly, and steady: every recent gap within a few days of the usual one.
  if (every < 5 || every > 31 || gaps.some((g) => Math.abs(g - every) > 3)) return null;
  const last = dates[dates.length - 1];
  // Not met for a long while: no longer a guide.
  if (daysBetween(last, today) > every * 3) return null;
  let next = plus(last, every);
  while (next < today) next = plus(next, every);
  return { date: next, planned: false, every };
}

const paceText = (every: number) => (every % 7 === 0 ? (every === 7 ? 'Every week' : every === 14 ? 'Every 2 weeks' : `Every ${every / 7} weeks`) : `Every ${every} days`);
const shortDay = (k: string) => parseDay(k).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

type Props = {
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  openNote: (id: string) => void;
  newEntry: (noteId: string) => void;
  goLogbook: () => void;
};

export function TodayView({ data, setData, openNote, newEntry, goLogbook }: Props) {
  const today = todayKey();
  const week = addDays(7);
  const meetings = data.notes
    .filter((n) => n.entries)
    .map((n) => ({ n, next: nextMeeting(n, today) }))
    .filter((x): x is { n: Note; next: NextMeeting } => !!x.next && x.next.date <= week)
    .sort((a, b) => a.next.date.localeCompare(b.next.date) || a.n.title.localeCompare(b.n.title));
  const now = meetings.filter((m) => m.next.date === today);
  const soon = meetings.filter((m) => m.next.date > today);

  const doneToday = data.todos.filter((t) => t.done && t.doneAt && dayKey(new Date(t.doneAt)) === today).length;
  const edited = data.notes.filter((n) => dayKey(new Date(n.updatedAt)) === today && n.title.trim()).sort((a, b) => b.updatedAt - a.updatedAt);
  const anyDue = data.todos.some((t) => !t.done && t.due && t.due <= today);

  const row = ({ n, next }: { n: Note; next: NextMeeting }, isToday: boolean) => {
    const badge = recurringBadge(n, data.people);
    const regulars = badge.person ? [] : regularsOf(n).slice(0, 3);
    const entry = n.entries!.find((e) => e.date === next.date);
    const written = !!entry?.body.trim();
    const tag = noteTag(n);
    const open = tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)).length : 0;
    const last = n.entries!.find((e) => e.date < today && e.body.trim());
    const status = next.planned ? (isToday ? (written ? 'Written up' : 'Entry ready') : written ? 'Agenda written' : 'Entry ready') : `${paceText(next.every!)}${last ? ` · last ${shortDay(last.date)}` : ''}`;
    return (
      <div key={n.id} className="today-meet">
        <button type="button" className="today-meet-main" onClick={() => openNote(n.id)}>
          <span className="today-meet-face">
          {regulars.length > 1 ? (
            <span className="recur-faces">
              {regulars.map((h) => (
                <span key={h} className="recur-face" style={{ background: personColor(h) }}>
                  {initials(personFor(data.people, h)?.name ?? h)}
                </span>
              ))}
            </span>
          ) : (
            <span className="recur-face" style={{ background: badge.color }}>
              {badge.text}
            </span>
          )}
          </span>
          <span className="today-meet-text">
            <span className="today-meet-name">
              {!isToday && <span className="today-meet-day">{parseDay(next.date).toLocaleDateString('en-GB', { weekday: 'short' })}</span>}
              {n.title.trim() || 'Untitled'}
            </span>
            <span className="today-meet-sub">{status}</span>
          </span>
          {open > 0 && <span className="today-meet-actions">{open} open {open === 1 ? 'action' : 'actions'}</span>}
        </button>
        {isToday && (
          <button
            type="button"
            className={written || entry ? 'btn secondary sm' : 'btn sm'}
            onClick={() => (entry ? openNote(n.id) : newEntry(n.id))}
          >
            {entry ? 'Open' : 'Start entry'}
          </button>
        )}
      </div>
    );
  };

  return (
    <div className="page wide today">
      <header className="page-head">
        <span className="page-icon">
          <Icon.Calendar className="c-red" width={26} height={26} />
        </span>
        <h1>Today</h1>
        <span className="today-date">{new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      </header>

      <section className="section">
        <h2 className="section-head">Meetings</h2>
        {now.length ? <div className="today-meets">{now.map((m) => row(m, true))}</div> : <p className="today-empty">No meetings today that Jot knows of.</p>}
      </section>

      <section className="section today-todos">
        <h2 className="section-head">To-dos</h2>
        {!anyDue && <p className="today-empty">Nothing due today.</p>}
        <TodosView scope={{ kind: 'today' }} data={data} setData={setData} embedded />
      </section>

      {soon.length > 0 && (
        <section className="section">
          <h2 className="section-head">Coming up</h2>
          <div className="today-meets">{soon.map((m) => row(m, false))}</div>
        </section>
      )}

      {(doneToday > 0 || edited.length > 0) && (
        <section className="section today-foot">
          {doneToday > 0 && (
            <button type="button" className="today-chip" onClick={goLogbook}>
              <Icon.Logbook className="c-green" width={15} height={15} /> {doneToday} done today
            </button>
          )}
          {edited.slice(0, 6).map((n) => (
            <button key={n.id} type="button" className="today-chip" onClick={() => openNote(n.id)}>
              {n.entries ? <Icon.Repeat className="c-purple" width={14} height={14} /> : <Icon.Note className="c-orange" width={14} height={14} />}
              {n.title.trim()}
            </button>
          ))}
        </section>
      )}
    </div>
  );
}
