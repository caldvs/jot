import { useEffect, useState } from 'react';

export type Todo = {
  id: string;
  title: string;
  done: boolean;
  doneAt?: number;
  due?: string; // YYYY-MM-DD
  createdAt: number;
};
/** One dated entry in a recurring note, e.g. one week's meeting. */
export type Entry = { id: string; date: string; body: string; createdAt: number };
/**
 * A note is one-time by default. A recurring note (weekly meeting, 1:1…) has `entries`, newest first,
 * and its `body` is unused.
 */
export type Note = {
  id: string;
  title: string;
  body: string;
  createdAt: number;
  updatedAt: number;
  entries?: Entry[];
  /** The #tag its actions (to-dos added in the note) carry. Follows the title; kept if the title is cleared. */
  actionTag?: string;
};
/** Something deleted: it waits in the Trash until restored or deleted for good. */
export type Trashed = { deletedAt: number } & (
  | { kind: 'todo'; item: Todo }
  | { kind: 'note'; item: Note }
  | { kind: 'entry'; item: Entry; noteId: string; noteTitle: string }
);
export type Data = { todos: Todo[]; notes: Note[]; trash: Trashed[] };

const KEY = 'jot.v1';
export const uid = () => crypto.randomUUID().slice(0, 8);

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const todayKey = () => dayKey(new Date());
export const addDays = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return dayKey(d);
};
export const parseDay = (k: string) => {
  const [y, m, d] = k.split('-').map(Number);
  return new Date(y, m - 1, d);
};

/** "Today", "Tomorrow", "Fri", or "Mon 8 Dec". */
export function dayLabel(k: string, long = false) {
  if (k === todayKey()) return 'Today';
  if (k === addDays(1)) return 'Tomorrow';
  if (k === addDays(-1)) return 'Yesterday';
  const d = parseDay(k);
  const diff = (d.getTime() - parseDay(todayKey()).getTime()) / 864e5;
  if (diff > 0 && diff < 7 && !long) return d.toLocaleDateString('en-GB', { weekday: 'long' });
  return d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

export function ago(t: number) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return dayLabel(dayKey(new Date(t)), true);
}

/** All of a note's text: title, body and every entry. */
export const noteText = (n: Note) => [n.title, n.body, ...(n.entries ?? []).map((e) => e.body)].join('\n');

export const tagsOf = (n: Note) => [...new Set([...noteText(n).matchAll(/(?:^|\s)#([\p{L}\d][\p{L}\d/_-]*)/gu)].map((m) => m[1].toLowerCase()))];

function seed(): Data {
  const now = Date.now();
  const t = (title: string, extra: Partial<Todo> = {}): Todo => ({ id: uid(), title, done: false, createdAt: now, ...extra });
  return {
    todos: [
      t('Reply to Sam about the roadmap #platform', { due: todayKey() }),
      t('Book dentist appointment', { due: todayKey() }),
      t('Review design crit notes #design'),
      t('Water the plants #home', { due: addDays(1) }),
      t('Prep slides for Thursday #platform', { due: addDays(3) }),
      t('Check in for flight #lisbon', { due: addDays(9) }),
      t('Find a pastéis de nata spot #lisbon'),
      t('Pack adapter and charger #lisbon'),
      t('Fix the squeaky door #home'),
      t('Read “The Design of Everyday Things”'),
      t('Try the new ramen place'),
      t('Send invoice for October', { done: true, doneAt: now - 864e5 }),
      t('Renew passport', { done: true, doneAt: now - 3 * 864e5 }),
    ],
    notes: [
      ...demoRecurring(),
      {
        id: uid(),
        title: 'Welcome to Jot',
        body: 'A calm place for todos and notes.\n\n• Every open to-do is in To-Dos; ticked ones go to the Logbook\n• Give a to-do a date and the soonest float to the top\n• Add #tags to a to-do and To-Dos groups it under that tag\n• Type a hashtag in a note, like #ideas, and it appears in the sidebar\n\nEverything is saved in this browser as you type. #jot',
        createdAt: now - 60e3,
        updatedAt: now - 60e3,
      },
      {
        id: uid(),
        title: 'Lisbon ideas',
        body: 'Alfama at sunset, LX Factory on Sunday, day trip to Sintra (go early).\n\nEat: Taberna da Rua das Flores, Time Out Market for lunch. #travel',
        createdAt: now - 2 * 864e5,
        updatedAt: now - 2 * 864e5,
      },
      {
        id: uid(),
        title: 'Weekly planning',
        body: 'Focus: ship the onboarding flow.\nRisks: design review slipping to Friday.\nOne thing to drop: the metrics dashboard. #work',
        createdAt: now - 5 * 864e5,
        updatedAt: now - 4 * 864e5,
      },
      {
        id: uid(),
        title: 'Sourdough',
        body: '500g flour, 350g water, 100g starter, 10g salt.\nBulk 5h at 24°C, fold every 30 min for the first 2h. Cold proof overnight. #recipes',
        createdAt: now - 12 * 864e5,
        updatedAt: now - 12 * 864e5,
      },
    ],
    trash: [],
  };
}

/** Lists were removed: a to-do that was in one gets the list's name as a #tag, so nothing is lost. */
function migrate(d: Data & { lists?: { id: string; name: string }[] }): Data {
  // Saved before the Trash existed / while notes had a cadence (dropped).
  d = { ...d, trash: d.trash ?? [], notes: d.notes.map(({ cadence: _, ...n }: Note & { cadence?: string }) => n) };
  if (!d.lists) return d;
  const tagFor = new Map(d.lists.map((l) => [l.id, slugTag(l.name)]));
  const todos = d.todos.map((t) => {
    const { listId, ...rest } = t as Todo & { listId?: string };
    const tag = listId && tagFor.get(listId);
    return tag && !todoTags(rest).includes(tag) ? { ...rest, title: `${rest.title} #${tag}` } : rest;
  });
  return { todos, notes: d.notes, trash: d.trash };
}

function load(): Data {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch {
    /* fall through to seed */
  }
  return seed();
}

export function useData() {
  const [data, setData] = useState<Data>(load);
  useEffect(() => {
    // Dev builds only, once: a few to-dos left open for a while, to show the age chips. Never in the installed app.
    if (!import.meta.env.DEV) return;
    if (!localStorage.getItem('jot.demo-recurring')) {
      localStorage.setItem('jot.demo-recurring', '1');
      setData((d) => ({ ...d, notes: [...d.notes, ...demoRecurring().filter((n) => !d.notes.some((x) => x.title === n.title))] }));
    }
    if (localStorage.getItem('jot.demo-aged-3')) return;
    localStorage.setItem('jot.demo-aged-3', '1');
    const ago = (days: number) => Date.now() - days * 864e5;
    const demos: [string, number][] = [
      ['Book the annual boiler service #home', 10],
      ['Reply to the landlord about the lease ! #home', 18],
      ['Write up the Q3 retro notes #work', 40],
      ['Sort out the old photo backups', 72],
    ];
    setData((d) => ({
      ...d,
      todos: [
        ...d.todos,
        ...demos
          .filter(([title]) => !d.todos.some((t) => t.title === title))
          .map(([title, days]): Todo => ({ id: uid(), title, done: false, createdAt: ago(days) })),
      ],
    }));
  }, []);
  useEffect(() => {
    localStorage.setItem(KEY, JSON.stringify(data));
  }, [data]);
  return [data, setData] as const;
}

/** A to-do's #tags, lower-cased, in the order written. */
export const todoTags = (t: Todo) => [...new Set([...t.title.matchAll(/(?:^|\s)#([\p{L}\d][\p{L}\d/_-]*)/gu)].map((m) => m[1].toLowerCase()))];
/** The title as shown: #tags lifted out into chips. */
export const plainTitle = (title: string) =>
  title
    .replace(/(^|\s)#[\p{L}\d][\p{L}\d/_-]*/gu, '')
    .replace(/(^|\s)!{1,2}(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/** A standalone `!!` is urgent (2), `!` is high (1), otherwise normal (0). */
export function priorityOf(t: Todo): 0 | 1 | 2 {
  const words = t.title.split(/\s+/);
  return words.includes('!!') ? 2 : words.includes('!') ? 1 : 0;
}

const TAG_COLORS = ['#007aff', '#af52de', '#ff9500', '#34c759', '#ff2d55', '#5ac8fa', '#a2845e', '#5856d6'];
/** Each tag keeps one colour, picked from its name. */
export function tagColor(tag: string) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/** Example recurring notes: a weekly meeting and a 1:1. */
function demoRecurring(): Note[] {
  const now = Date.now();
  const e = (daysAgo: number, body: string): Entry => ({ id: uid(), date: addDays(-daysAgo), body, createdAt: now - daysAgo * 864e5 });
  return [
    {
      id: uid(),
      title: 'Weekly team sync',
      body: '',
      createdAt: now - 21 * 864e5,
      updatedAt: now - 7 * 864e5,
      entries: [
        e(7, 'Onboarding flow: design signed off, build starts Monday.\nRisk: API rate limits on the partner sandbox. Sam to ask for a higher quota.\nNext week: demo the first screens. #platform'),
        e(14, 'Retro on the release: rollback took 40 min, too long. Agreed to script it.\nHiring: two final-round interviews this week.'),
        e(21, 'Kick-off for Q4. Priorities: onboarding, billing migration, on-call rota.\nEveryone to add their holiday dates to the calendar.'),
      ],
    },
    {
      id: uid(),
      title: '1:1 with Sam',
      body: '',
      createdAt: now - 30 * 864e5,
      updatedAt: now - 16 * 864e5,
      entries: [
        e(16, 'Feeling stretched across two projects. Agreed to hand billing to Priya by end of month.\nWants to lead the next design review.\nFollow up: check in on the handover.'),
        e(30, 'Settling in well. Goals for the quarter: own the onboarding flow end to end, present at the all-hands.'),
      ],
    },
  ];
}

// ---- Trash ----
const sortEntries = (es: Entry[]) => [...es].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
const toTrash = (d: Data, t: Trashed): Data => ({ ...d, trash: [t, ...d.trash.filter((x) => x.item.id !== t.item.id)] });

export const trashTodo = (d: Data, id: string): Data => {
  const item = d.todos.find((t) => t.id === id);
  return item ? toTrash({ ...d, todos: d.todos.filter((t) => t.id !== id) }, { kind: 'todo', item, deletedAt: Date.now() }) : d;
};
export const trashNote = (d: Data, id: string): Data => {
  const item = d.notes.find((n) => n.id === id);
  return item ? toTrash({ ...d, notes: d.notes.filter((n) => n.id !== id) }, { kind: 'note', item, deletedAt: Date.now() }) : d;
};
export const trashEntry = (d: Data, noteId: string, entryId: string): Data => {
  const note = d.notes.find((n) => n.id === noteId);
  const item = note?.entries?.find((e) => e.id === entryId);
  if (!note || !item) return d;
  const notes = d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entryId) } : n));
  return toTrash({ ...d, notes }, { kind: 'entry', item, noteId, noteTitle: note.title, deletedAt: Date.now() });
};

/** Put a trashed thing back. An entry whose note is also in the Trash brings the note back with it. */
export function restore(d: Data, id: string): Data {
  const t = d.trash.find((x) => x.item.id === id);
  if (!t) return d;
  let next: Data = { ...d, trash: d.trash.filter((x) => x !== t) };
  if (t.kind === 'todo') next = { ...next, todos: [...next.todos, t.item] };
  if (t.kind === 'note') next = { ...next, notes: [...next.notes, t.item] };
  if (t.kind === 'entry') {
    if (!next.notes.some((n) => n.id === t.noteId)) next = restore(next, t.noteId);
    next = {
      ...next,
      notes: next.notes.map((n) => (n.id === t.noteId && !n.entries?.some((e) => e.id === t.item.id) ? { ...n, entries: sortEntries([t.item, ...(n.entries ?? [])]) } : n)),
    };
  }
  return next;
}

/** Delete for good. A note's trashed entries go with it, as there is nothing left to restore them into. */
export const purge = (d: Data, id: string): Data => ({
  ...d,
  trash: d.trash.filter((x) => x.item.id !== id && !(x.kind === 'entry' && x.noteId === id)),
});

// ---- Note actions ----
/** A name as a #tag: "1:1 with Sam" → "1-1-with-sam". */
export const slugTag = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\d]+/gu, '-')
    .replace(/^-|-$/g, '');
/** The tag a note's actions carry, or '' while it has no title. */
export const noteTag = (n: Note) => n.actionTag || slugTag(n.title);

/** Swap one #tag for another in every to-do (open, done and trashed) that has it. */
export function retag(d: Data, from: string, to: string): Data {
  if (!from || !to || from === to) return d;
  const re = new RegExp(`(^|\\s)#${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=\\s|$)`, 'giu');
  const fix = (t: Todo): Todo => (todoTags(t).includes(from) ? { ...t, title: t.title.replace(re, `$1#${to}`) } : t);
  return {
    ...d,
    todos: d.todos.map(fix),
    trash: d.trash.map((x) => (x.kind === 'todo' ? { ...x, item: fix(x.item) } : x)),
  };
}
