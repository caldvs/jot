/**
 * What I Did: everything you got done in a period, in one place. The to-dos you ticked off, the meetings you
 * had (with what they decided) and the notes you wrote, day by day like a diary. Not a report: no totals or
 * charts. A month or a quarter goes week by week, each week a short paragraph that opens into its days.
 */
import { withoutMarkers } from './actions';
import { useEffect, useRef, useState } from 'react';
import * as Icon from './icons';
import { useOfferUndo } from './Undo';
import { copyText } from './summary';
import { splitOutcome } from './outcome';
import { boardName, showBoard } from './boards';
import { DocIcon } from './ScratchAttachments';
import { dayKey, initials, MENTION_RE, noteTag, parseDay, personColor, personFor, plainTitle, todayKey, todoTags, type Data, type Note } from './store';

type Period = { kind: 'week' | 'month' | 'quarter'; offset: number } | { kind: 'custom'; from: string; to: string };

/** A scratch or whiteboard attached to a meeting day or note. */
type Att = { kind: 'scratch' | 'board'; id: string; label: string };

type Item =
  | { kind: 'meeting'; key: string; noteId: string; title: string; outcome: string; decisions: string; people: string[]; atts: Att[] }
  | { kind: 'todo'; key: string; title: string; from?: Note; at: number }
  | { kind: 'note'; key: string; noteId: string; title: string; fresh: boolean; outcome: string; people: string[]; atts: Att[] };

type Day = { day: string; items: Item[] };

const fmt = (k: string, o: Intl.DateTimeFormatOptions) => parseDay(k).toLocaleDateString('en-GB', o);
const shift = (k: string, days: number) => {
  const d = parseDay(k);
  d.setDate(d.getDate() + days);
  return dayKey(d);
};
/** The Monday of the week a day is in. */
const monday = (k: string) => shift(k, -((parseDay(k).getDay() + 6) % 7));

/** The first and last day of a period, and what to call it. */
function rangeOf(p: Period): { from: string; to: string; title: string; sub: string } {
  const today = todayKey();
  if (p.kind === 'custom') {
    const [from, to] = p.from <= p.to ? [p.from, p.to] : [p.to, p.from];
    return { from, to, title: `${fmt(from, { day: 'numeric', month: 'short' })} – ${fmt(to, { day: 'numeric', month: 'short', year: 'numeric' })}`, sub: 'Your dates' };
  }
  if (p.kind === 'week') {
    const from = shift(monday(today), p.offset * 7);
    const to = shift(from, 6);
    const title = p.offset === 0 ? 'This week' : p.offset === -1 ? 'Last week' : `Week of ${fmt(from, { day: 'numeric', month: 'short' })}`;
    return { from, to, title, sub: `${fmt(from, { weekday: 'short', day: 'numeric' })} – ${fmt(to, { weekday: 'short', day: 'numeric', month: 'long' })}${p.offset === 0 ? ' · so far' : ''}` };
  }
  const now = parseDay(today);
  const months = p.kind === 'month' ? 1 : 3;
  const startMonth = p.kind === 'month' ? now.getMonth() + p.offset : Math.floor(now.getMonth() / 3) * 3 + p.offset * 3;
  const start = new Date(now.getFullYear(), startMonth, 1);
  const end = new Date(start.getFullYear(), start.getMonth() + months, 0);
  const from = dayKey(start);
  const to = dayKey(end);
  const thisYear = start.getFullYear() === now.getFullYear();
  if (p.kind === 'month') {
    const name = start.toLocaleDateString('en-GB', { month: 'long', ...(thisYear ? {} : { year: 'numeric' }) });
    return { from, to, title: name, sub: p.offset === 0 ? 'This month · so far' : p.offset === -1 ? 'Last month' : `${start.getFullYear()}` };
  }
  const q = Math.floor(start.getMonth() / 3) + 1;
  return {
    from,
    to,
    title: `Q${q} ${start.getFullYear()}`,
    sub: `${start.toLocaleDateString('en-GB', { month: 'long' })} – ${end.toLocaleDateString('en-GB', { month: 'long' })}${p.offset === 0 ? ' · so far' : ''}`,
  };
}

/** @handles as names. */
const named = (d: Data, text: string) => text.replace(MENTION_RE, (_m, pre: string, h: string) => `${pre}${personFor(d.people, h)?.name ?? h}`);

/** What a meeting decided: the lines under its "Decisions" heading, run together. */
function decisionsIn(body: string) {
  const out: string[] = [];
  let inside = false;
  for (const line of body.split('\n')) {
    const head = line.match(/^\s*#{1,6}\s+(.*)$/) ?? line.match(/^\s*\*\*(.+?)\*\*\s*:?\s*$/);
    if (head) {
      inside = /^decisions?\b/i.test(head[1].trim());
      continue;
    }
    const text = line.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, '').trim();
    if (inside && /\w/.test(text)) out.push(text.replace(/[.;]\s*$/, ''));
  }
  return out.join('; ');
}

/** A meeting's outcome on one line: a list's points run together. */
function oneLine(text: string) {
  const lines = text
    .split('\n')
    .map((l) => l.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, '').trim())
    .filter((l) => /\w/.test(l));
  return lines.length > 1 ? lines.map((l) => l.replace(/[.;]\s*$/, '')).join('; ') : (lines[0] ?? '');
}

/** Writing in a meeting beyond its template's headings and empty bullets. */
const hasWriting = (body: string) => body.split('\n').some((l) => !/^\s*#/.test(l) && /\w/.test(l.replace(/^\s*(?:[-*+]\s+(?:\[[ xX]\]\s+)?|\d+\.\s+)/, '')));

/** Who a meeting was with: who was there that day, else the note's people, else a 1:1's person by its title. */
function whoWasThere(data: Data, n: Note, people?: string[]) {
  if (people?.length) return people;
  if (n.people?.length) return n.people;
  const one = /^1[:-]1 with (.+)$/i.exec(n.title.trim())?.[1].toLowerCase();
  const p = one && data.people.find((x) => x.name.toLowerCase() === one || x.name.toLowerCase().startsWith(`${one} `));
  return p ? [p.handle] : [];
}

/** Everything done between two days, grouped by day, newest first. */
function gather(data: Data, from: string, to: string): Day[] {
  const days = new Map<string, Item[]>();
  const add = (day: string, item: Item) => {
    if (day < from || day > to) return;
    days.set(day, [...(days.get(day) ?? []), item]);
  };
  // What's attached to each meeting day or note, oldest first.
  const atts = new Map<string, Att[]>();
  const attach = (owner: string | undefined, a: Att) => owner && atts.set(owner, [...(atts.get(owner) ?? []), a]);
  for (const sc of [...(data.scratches ?? [])].sort((a, b) => a.createdAt - b.createdAt))
    attach(sc.for, { kind: 'scratch', id: sc.id, label: sc.text.split('\n').find((l) => l.trim())?.trim() ?? 'Scratch' });
  for (const b of [...(data.boards ?? [])].sort((a, b) => a.createdAt - b.createdAt)) attach(b.for, { kind: 'board', id: b.id, label: boardName(data, b) });
  const byTag = new Map(data.notes.filter((n) => n.title.trim()).map((n) => [noteTag(n), n]));

  for (const n of data.notes) {
    if (n.entries) {
      for (const e of n.entries) {
        if (!hasWriting(e.body) && !atts.has(e.id)) continue;
        const { main, outcome } = splitOutcome(withoutMarkers(e.body));
        add(e.date, {
          kind: 'meeting',
          key: e.id,
          noteId: n.id,
          title: n.title.trim() || 'Untitled meeting',
          outcome: named(data, oneLine(outcome)),
          decisions: named(data, decisionsIn(main)),
          people: whoWasThere(data, n, e.people),
          atts: atts.get(e.id) ?? [],
        });
      }
    } else if (n.title.trim() || n.body.trim()) {
      const created = dayKey(new Date(n.createdAt));
      add(dayKey(new Date(n.updatedAt)), {
        kind: 'note',
        key: n.id,
        noteId: n.id,
        title: n.title.trim() || 'Untitled note',
        fresh: created >= from,
        outcome: named(data, oneLine(splitOutcome(n.body).outcome)),
        people: n.people ?? [],
        atts: atts.get(n.id) ?? [],
      });
    }
  }
  for (const t of data.todos) {
    if (!t.done || !t.doneAt) continue;
    const from = todoTags(t).map((tag) => byTag.get(tag)).find(Boolean);
    add(dayKey(new Date(t.doneAt)), { kind: 'todo', key: t.id, title: named(data, plainTitle(t.title)).trim(), from, at: t.doneAt });
  }

  const order = { meeting: 0, todo: 1, note: 2 };
  return [...days.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([day, items]) => ({ day, items: items.sort((a, b) => order[a.kind] - order[b.kind] || (a.kind === 'todo' && b.kind === 'todo' ? b.at - a.at : 0)) }));
}

/** "Product sync, two 1:1s": the same meeting twice is said once with a count. */
function listOf(titles: string[], max = 4) {
  const counts = new Map<string, number>();
  for (const t of titles) counts.set(t, (counts.get(t) ?? 0) + 1);
  const words = ['', '', 'twice', 'three times', 'four times'];
  const parts = [...counts].map(([t, n]) => (n > 1 ? `${t} ${words[n] ?? `${n} times`}` : t));
  return parts.length > max ? `${parts.slice(0, max).join(', ')}…` : parts.join(', ');
}

const MENU: { label: string; p: Period }[] = [
  { label: 'This week', p: { kind: 'week', offset: 0 } },
  { label: 'Last week', p: { kind: 'week', offset: -1 } },
  { label: 'This month', p: { kind: 'month', offset: 0 } },
  { label: 'Last month', p: { kind: 'month', offset: -1 } },
  { label: 'This quarter', p: { kind: 'quarter', offset: 0 } },
];

export function DoneView({ data, openNote }: { data: Data; openNote: (id: string) => void }) {
  const [period, setPeriod] = useState<Period>({ kind: 'week', offset: 0 });
  const [menu, setMenu] = useState(false);
  const [custom, setCustom] = useState(() => ({ from: shift(todayKey(), -13), to: todayKey() }));
  const [open, setOpen] = useState<Set<string>>(new Set());
  const box = useRef<HTMLSpanElement>(null);
  const notice = useOfferUndo();

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setMenu(false);
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setMenu(false);
    window.addEventListener('mousedown', close);
    window.addEventListener('keydown', esc);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('keydown', esc);
    };
  }, [menu]);

  const { from, to, title, sub } = rangeOf(period);
  const days = gather(data, from, to);
  const long = (parseDay(to).getTime() - parseDay(from).getTime()) / 864e5 > 13;
  const step = (by: number) => {
    setOpen(new Set());
    if (period.kind === 'custom') {
      const len = Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 864e5) + 1;
      setPeriod({ kind: 'custom', from: shift(from, by * len), to: shift(to, by * len) });
    } else setPeriod({ ...period, offset: period.offset + by });
  };
  const pick = (p: Period) => {
    setPeriod(p);
    setOpen(new Set());
    setMenu(false);
  };
  const isNow = period.kind !== 'custom' && period.offset === 0;
  const doneCount = days.reduce((n, d) => n + d.items.filter((i) => i.kind === 'todo').length, 0);

  // A longer period goes week by week.
  const weeks = long
    ? [...days.reduce((m, d) => m.set(monday(d.day), [...(m.get(monday(d.day)) ?? []), d]), new Map<string, Day[]>())]
    : [];

  const copy = async () => {
    const lines = [`**${title}**`, ''];
    const attLines = (atts: Att[]) => atts.forEach((a) => lines.push(`  - ${a.kind === 'scratch' ? 'Scratch' : 'Whiteboard'}: ${a.label}`));
    for (const d of days) {
      lines.push(`*${fmt(d.day, { weekday: 'long', day: 'numeric', month: 'short' })}*`);
      for (const it of d.items) {
        if (it.kind === 'meeting') {
          const said = it.outcome ? `: ${it.outcome}` : it.decisions ? ` (decided: ${it.decisions})` : '';
          lines.push(`- Met: ${it.title}${it.people.length ? ` (${names(it.people)})` : ''}${said}`);
          attLines(it.atts);
        }
        else if (it.kind === 'todo') lines.push(`- Done: ${it.title}`);
        else {
          lines.push(`- ${it.people.length ? `Met (${names(it.people)})` : it.fresh ? 'Wrote' : 'Updated'}: ${it.title}${it.outcome ? `: ${it.outcome}` : ''}`);
          attLines(it.atts);
        }
      }
      lines.push('');
    }
    const ok = await copyText(lines.join('\n').trim());
    notice(ok ? `Copied ${title.toLowerCase().startsWith('this') || title.toLowerCase().startsWith('last') ? title.toLowerCase() : title}` : 'Couldn’t copy');
  };

  const names = (handles: string[]) => handles.map((h) => personFor(data.people, h)?.name ?? h).join(', ');
  /** Who it was with, as small avatars by the title. */
  const faces = (handles: string[]) =>
    handles.length > 0 && (
      <span className="did-faces" title={names(handles)}>
        {handles.slice(0, 5).map((h) => (
          <i key={h} style={{ background: personColor(h) }}>
            {initials(personFor(data.people, h)?.name ?? h)}
          </i>
        ))}
        {handles.length > 5 && <i className="more">+{handles.length - 5}</i>}
      </span>
    );
  const row = (it: Item) => {
    // Meetings and notes look the same: a page mark, the title with who it was with, then what came of it.
    if (it.kind === 'meeting' || it.kind === 'note')
      return (
        <button key={it.key} type="button" className="did-item" onClick={() => openNote(it.noteId)}>
          {/* One icon for every meeting; the colour says which kind: purple recurring, orange ad hoc. */}
          <i className={it.kind === 'meeting' ? 'did-mark sheet recurring' : 'did-mark sheet'} />
          <span>
            <span className="did-head">
              <b>{it.title}</b>
              {it.kind === 'note' && !it.people.length && <span className="did-from">· {it.fresh ? 'new' : 'edited'}</span>}
              {faces(it.people)}
            </span>
            {it.outcome ? (
              <span className="did-sub did-outcome">
                <em>Outcome</em>{it.outcome}
              </span>
            ) : (
              it.kind === 'meeting' &&
              it.decisions && (
                <span className="did-sub">
                  <em>Decided</em>{it.decisions}
                </span>
              )
            )}
            {it.atts.length > 0 && (
              <span className="did-atts">
                {it.atts.map((a) =>
                  a.kind === 'scratch' ? (
                    <span key={a.id} className="did-att" title="Scratch">
                      <DocIcon size={12} />
                      <span>{a.label}</span>
                    </span>
                  ) : (
                    <span
                      key={a.id}
                      role="link"
                      tabIndex={-1}
                      className="did-att board"
                      title="Open the whiteboard"
                      onClick={(e) => {
                        e.stopPropagation();
                        showBoard(a.id);
                      }}
                    >
                      <Icon.Whiteboard width={12} height={12} />
                      <span>{a.label}</span>
                    </span>
                  ),
                )}
              </span>
            )}
          </span>
        </button>
      );
    return (
      <button key={it.key} type="button" className="did-item" disabled={!it.from} onClick={() => it.from && openNote(it.from.id)}>
        <i className="did-mark done" />
        <span>
          {it.title}
          {it.from && <span className="did-from"> · {it.from.title.trim()}</span>}
        </span>
      </button>
    );
  };
  const dayRows = (list: Day[]) =>
    list.map((d) => (
      <section key={d.day} className="did-day">
        <span className="did-date">
          <span>{fmt(d.day, { weekday: 'short' })}</span>
          <b>{parseDay(d.day).getDate()}</b>
          <span>{fmt(d.day, { month: 'short' })}</span>
        </span>
        <div className="did-items">{d.items.map(row)}</div>
      </section>
    ));

  return (
    <div className="page did">
      <header className="page-head">
        <span className="page-icon">
          <Icon.Clock className="c-indigo" width={26} height={26} />
        </span>
        <span className="did-title" ref={box}>
          <button type="button" className="did-title-btn" aria-expanded={menu} onClick={() => setMenu((m) => !m)}>
            <h1>{title}</h1>
            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
              <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
          {menu && (
            <span className="fmt-menu did-menu" role="menu">
              {MENU.map((m) => (
                <button key={m.label} type="button" role="menuitem" className={`fmt-menu-item${JSON.stringify(m.p) === JSON.stringify(period) ? ' on' : ''}`} onClick={() => pick(m.p)}>
                  <span>{m.label}</span>
                </button>
              ))}
              <span className="tpl-head">Your dates</span>
              <span className="did-custom">
                <input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, from: e.target.value }))} aria-label="From" />
                <span>–</span>
                <input type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom((c) => ({ ...c, to: e.target.value }))} aria-label="To" />
                <button type="button" className="mac-btn" onClick={() => pick({ kind: 'custom', ...custom })}>
                  Show
                </button>
              </span>
            </span>
          )}
        </span>
        <button type="button" className="icon-btn" title="Earlier" onClick={() => step(-1)}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="icon-btn" title="Later" disabled={isNow} onClick={() => step(1)}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true">
            <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="icon-btn" title="Copy this list, to paste into an update" disabled={!days.length} onClick={copy}>
          <Icon.Copy />
        </button>
      </header>
      <p className="did-range">
        {sub}
        {/* How many to-dos got done in the period: the one number worth having. */}
        <span className="did-count" title="To-dos ticked off in this period">
          <i className="did-mark done" />
          {doneCount} {doneCount === 1 ? 'to-do' : 'to-dos'} done
        </span>
      </p>

      {!days.length ? (
        <p className="did-empty">{isNow ? 'Nothing done yet. Ticked-off to-dos, meetings and notes will show up here as you go.' : 'Nothing done in this period.'}</p>
      ) : long ? (
        weeks.map(([wk, list]) => {
          const items = list.flatMap((d) => d.items);
          const meetings = items.filter((i) => i.kind === 'meeting').map((i) => i.title);
          const todos = items.filter((i) => i.kind === 'todo').map((i) => i.title);
          const notes = items.filter((i) => i.kind === 'note').map((i) => i.title);
          const shown = open.has(wk);
          const cut = new Set(meetings).size > 4 || new Set(todos).size > 3 || new Set(notes).size > 3;
          return (
            <section key={wk} className="did-week">
              <h2>
                Week of {fmt(wk, { day: 'numeric', month: 'short' })}
                {wk === monday(todayKey()) && <span>so far</span>}
              </h2>
              {shown ? (
                dayRows(list)
              ) : (
                <div className="did-items">
                  {meetings.length > 0 && (
                    <p className="did-item flat">
                      <i className="did-mark sheet recurring" />
                      <span>{listOf(meetings)}</span>
                    </p>
                  )}
                  {todos.length > 0 && (
                    <p className="did-item flat">
                      <i className="did-mark done" />
                      <span>{listOf(todos, 3)}</span>
                    </p>
                  )}
                  {notes.length > 0 && (
                    <p className="did-item flat">
                      <i className="did-mark sheet" />
                      <span>{listOf(notes, 3)}</span>
                    </p>
                  )}
                </div>
              )}
              <button type="button" className="did-more" onClick={() => setOpen((s) => new Set(shown ? [...s].filter((x) => x !== wk) : [...s, wk]))}>
                {shown ? 'Show less' : cut ? `Show all ${items.length}` : 'Show by day'}
              </button>
            </section>
          );
        })
      ) : (
        dayRows(days)
      )}
    </div>
  );
}
