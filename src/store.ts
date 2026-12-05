import type { CSSProperties } from 'react';
import { TOP } from './folders';

export type Todo = {
  id: string;
  title: string;
  done: boolean;
  doneAt?: number;
  /** Started (In Progress) and when; cleared when it's done or put back. Saved as `- [/]`. */
  startedAt?: number;
  due?: string; // YYYY-MM-DD
  /** A time on the due day, "17:00". Saved with the date: `due:2026-11-27T17:00`. */
  dueTime?: string;
  /**
   * When a to-do with a time notifies, before that time (see reminders.ts): `at`, `10m`, `1h`, `1d` or
   * `nudge` (morning of, 1 hour, 10 minutes). Unset means 1 hour before; `off` means no notification.
   */
  remind?: string;
  createdAt: number;
};
/** One dated entry in a recurring note, e.g. one week's meeting. */
export type Entry = {
  id: string;
  date: string;
  body: string;
  createdAt: number;
  /** Who was there: people's @handles. */
  people?: string[];
  /** Front-matter lines Jot doesn't use, kept as written. */
  meta?: string;
};
/** Someone you work with. Mentioned as @handle in to-dos and notes; a note's participants are handles too. */
export type Person = {
  id: string;
  name: string;
  /** What follows @: their first name, lower-cased ("@maya"); made unique when two share one. */
  handle: string;
  createdAt: number;
  /** Free text: role, team, anything worth remembering. Markdown. */
  details?: string;
  /** Front-matter lines Jot doesn't use, kept as written. */
  meta?: string;
};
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
  /** Who it's with: people's @handles. (A recurring note keeps them per entry.) */
  people?: string[];
  /** A recurring note's schedule, as written: "every 2 weeks on wed at 10:00 from 2026-11-25" (see schedule.ts). */
  repeats?: string;
  /** In Notes (not Meetings): the collection it's in (a Collection's id). Saved under pages/<collection>/. */
  collection?: string;
  /** Front-matter lines Jot doesn't use, kept as written. */
  meta?: string;
  /**
   * A note in Notes whose file Jot wouldn't have named that way (made in Obsidian, say): the file's name and the title
   * read from it. While the title stays the same, the file keeps its name, and a file without a "# Title" line
   * (`heading: false`) isn't given one. Renaming the note renames the file, as usual.
   */
  file?: { name: string; title: string; heading?: false };
};
/**
 * A scratch pad saved into a meeting (⌃⌥N, then ⌘S): kept apart from the notes, shown as a small attachment under
 * them. `for` is the meeting entry's id, or a one-off note's. Saved as scratch/<meeting> <date> <time>.md.
 */
/** `for`: the meeting entry or note it's attached to; none for one kept only in Scratches. `updatedAt`: when it was last edited, if it has been. */
export type Scratch = { id: string; for?: string; createdAt: number; updatedAt?: number; text: string };
/**
 * A whiteboard (Excalidraw): in Whiteboards, and maybe attached to a meeting day or one-off note (`for`, its id).
 * `scene` is Excalidraw's own JSON, so the file opens on excalidraw.com too. Saved as whiteboards/<title>.excalidraw.md.
 */
export type Board = { id: string; title: string; for?: string; createdAt: number; updatedAt: number; scene: string };
/** A folder of general notes in Notes ("Engineering", "Personal"): a folder under pages/, maybe inside another one. */
export type Collection = {
  id: string;
  name: string;
  color: string;
  createdAt: number;
  /** The folder it's inside, if it isn't a top-level one (see folders.ts). Its colour is then its top folder's. */
  parent?: string;
  /** Front-matter lines Jot doesn't use, kept as written. */
  meta?: string;
};
/** The colours a collection can have, in the order the picker shows them. */
export const COLLECTION_COLORS = ['#007aff', '#34a853', '#ff9500', '#af52de', '#ff3b30', '#12a594', '#c99a2e', '#8e8e93'];
/** Something deleted: it waits in the Trash until restored or deleted for good. */
export type Trashed = { deletedAt: number } & (
  | { kind: 'todo'; item: Todo }
  /** `todos`: the open actions written in a meeting, which go to the Trash with it and come back with it. */
  | { kind: 'note'; item: Note; todos?: Todo[] }
  | { kind: 'entry'; item: Entry; noteId: string; noteTitle: string; todos?: Todo[] }
);
export type Data = {
  todos: Todo[];
  notes: Note[];
  people: Person[];
  trash: Trashed[];
  /** Notes' collections (see Collection). Missing in data from before Notes had them. */
  collections?: Collection[];
  /** Scratch pads saved into meetings (see Scratch). Missing when there are none. */
  scratches?: Scratch[];
  /** Whiteboards (see Board). Missing when there are none. */
  boards?: Board[];
  /** The old Todos folder already brought in. */
  importedFrom?: string;
  /** What this folder is as a space (Work, Personal…). Missing until you set it. */
  space?: Space;
};

/** The parts of Jot a space can hide. Hiding only hides: the files stay, and come back when turned on. */
export type Feature = 'meetings' | 'people' | 'done' | 'logbook';
export const FEATURES: { id: Feature; label: string }[] = [
  { id: 'meetings', label: 'Meetings and 1:1s' },
  { id: 'people', label: 'People' },
  { id: 'done', label: 'What I Did' },
  { id: 'logbook', label: 'Logbook' },
];
export const SPACE_ICONS = ['work', 'home', 'star', 'folder'] as const;
export type SpaceIcon = (typeof SPACE_ICONS)[number];
/**
 * A folder as a space: its colour, icon and what it shows, kept in the folder (.jot/space.json) so it looks the same on
 * any Mac. Its name is the folder's: rename the folder to rename the space (nothing to go stale when one's copied).
 */
export type Space = {
  color?: string;
  icon?: SpaceIcon;
  hide?: Feature[];
  /** Meetings as a page of their own, the note sliding over it, rather than a list beside the note. */
  meetingsPage?: boolean;
};
/** The space's name (its folder's), colour and icon. */
export const spaceLook = (s: Space | undefined, folderPath: string | null) => ({
  name: folderPath?.split('/').filter(Boolean).pop() || 'Jot',
  color: s?.color ?? '#5856d6',
  icon: s?.icon ?? ('folder' as SpaceIcon),
});
export const shows = (s: Space | undefined, f: Feature) => !s?.hide?.includes(f);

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
export const noteText = (n: Note) => [n.title, n.body, ...(n.entries ?? []).map((e) => e.body)].join('\n').replace(/<!-- todo:[\w-]+ --> ?/g, '');

/** A note's #tags. A tag needs a letter, as in Obsidian, so "PR #21" or "#1" stay text. */
export const tagsOf = (n: Note) => [...new Set([...noteText(n).matchAll(/(?:^|\s)#((?=[\p{L}\d/_-]*\p{L})[\p{L}\d][\p{L}\d/_-]*)/gu)].map((m) => m[1].toLowerCase()))];

export function seed(): Data {
  const now = Date.now();
  const t = (title: string, extra: Partial<Todo> = {}): Todo => ({ id: uid(), title, done: false, createdAt: now, ...extra });
  return {
    people: [
      { id: uid(), name: 'Sam Patel', handle: 'sam', createdAt: now, details: 'Product Designer' },
      { id: uid(), name: 'Maya Okafor', handle: 'maya', createdAt: now, details: 'Engineering Manager' },
    ],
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
  d = { ...d, trash: d.trash ?? [], people: d.people ?? [], notes: d.notes.map(({ cadence: _, ...n }: Note & { cadence?: string }) => n) };
  if (!d.lists) return d;
  const tagFor = new Map(d.lists.map((l) => [l.id, slugTag(l.name)]));
  const todos = d.todos.map((t) => {
    const { listId, ...rest } = t as Todo & { listId?: string };
    const tag = listId && tagFor.get(listId);
    return tag && !todoTags(rest).includes(tag) ? { ...rest, title: `${rest.title} #${tag}` } : rest;
  });
  return { todos, notes: d.notes, people: d.people, trash: d.trash };
}

/** What Jot kept in this window's local storage before it saved to a folder (and still does in a plain built page). */
export function loadLocal(): Data | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return migrate(JSON.parse(raw));
  } catch {
    /* unreadable: nothing to bring over */
  }
  return null;
}
export const saveLocal = (d: Data) => localStorage.setItem(KEY, JSON.stringify(d));

/** Where a brand-new Jot starts: sample to-dos and notes in development, empty in the app. */
export const fresh = (): Data => (import.meta.env.DEV ? seed() : { todos: [], notes: [], people: [], trash: [] });

/** A to-do's #tags, lower-cased, in the order written. */
export const todoTags = (t: Todo) => [...new Set([...t.title.matchAll(/(?:^|\s)#((?=[\p{L}\d/_-]*\p{L})[\p{L}\d][\p{L}\d/_-]*)/gu)].map((m) => m[1].toLowerCase()))];
/** The title as shown: #tags lifted out into chips. */
export const plainTitle = (title: string) =>
  title
    .replace(/(^|\s)#(?=[\p{L}\d/_-]*\p{L})[\p{L}\d][\p{L}\d/_-]*/gu, '')
    .replace(/(^|\s)(?:!{1,2}|\?)(?=\s|$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Moves a to-do to another category: To-Dos groups by the first #tag, so that tag becomes `to`
 * (any other tags stay). `null` moves it to no category: every tag comes off.
 */
export function withCategory(title: string, to: string | null) {
  const TAG = /(^|\s)#((?=[\p{L}\d/_-]*\p{L})[\p{L}\d][\p{L}\d/_-]*)/gu;
  const tidy = (s: string) => s.replace(/\s+/g, ' ').trim();
  if (to === null) return tidy(title.replace(TAG, '$1'));
  const tag = slugTag(to);
  if (!tag) return title;
  const first = [...title.matchAll(TAG)][0];
  // Drop the tag if it's already further along, so it isn't there twice.
  const rest = (s: string) => s.replace(TAG, (m, pre: string, t: string) => (t.toLowerCase() === tag ? pre : m));
  if (!first) return `${tidy(title)} #${tag}`;
  const at = first.index! + first[1].length;
  const before = title.slice(0, at);
  const after = title.slice(at + 1 + first[2].length);
  return tidy(`${before}#${tag}${rest(after)}`);
}

export type Priority = -1 | 0 | 1 | 2;
/** A standalone `!!` is urgent (2), `!` is high (1), `?` is low (-1), otherwise normal (0). */
export function priorityOf(t: Todo): Priority {
  const words = t.title.split(/\s+/);
  return words.includes('!!') ? 2 : words.includes('!') ? 1 : words.includes('?') ? -1 : 0;
}
/** The title with its priority marker swapped for another (none for normal). */
export function withPriority(title: string, p: Priority) {
  const bare = title.replace(/(^|\s)(?:!{1,2}|\?)(?=\s|$)/g, '$1').replace(/\s+/g, ' ').trim();
  const mark = { [-1]: '?', 0: '', 1: '!', 2: '!!' }[p];
  return mark ? `${bare} ${mark}` : bare;
}

/** Sets a tag chip's colour: `<span className="tag" style={tagStyle(t)}>`. Every chip in the app is styled by `.tag`. */
export const tagStyle = (tag: string) => ({ '--tag': tagColor(tag) }) as CSSProperties;

const TAG_COLORS = ['#007aff', '#af52de', '#ff9500', '#34c759', '#ff2d55', '#5ac8fa', '#a2845e', '#5856d6'];
/** Each tag keeps one colour, picked from its name. */
export function tagColor(tag: string) {
  let h = 0;
  for (const c of tag) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return TAG_COLORS[h % TAG_COLORS.length];
}

/**
 * People's avatar colours. Rather than hashing (where eight colours soon repeat), everyone gets the next
 * colour in turn, in the order they were added, so the first sixteen people all look different.
 * The order is set from the app's People list (setPeopleOrder); a handle not in it falls back to a hash.
 */
const PERSON_COLORS = ['#e5484d', '#0091ff', '#30a46c', '#8e4ec6', '#f76b15', '#12a594', '#d6409f', '#3e63dd', '#c99a2e', '#5b8ba8', '#7c66dc', '#0797b9', '#978365', '#ad5d8a', '#46a758', '#ad7f58'];
let personOrder = new Map<string, number>();
export function setPeopleOrder(people: Person[]) {
  const sorted = [...people].sort((a, b) => a.createdAt - b.createdAt || a.handle.localeCompare(b.handle));
  personOrder = new Map(sorted.map((p, i) => [p.handle.toLowerCase(), i]));
}
export function personColor(handle: string) {
  const i = personOrder.get(handle.toLowerCase());
  if (i !== undefined) return PERSON_COLORS[i % PERSON_COLORS.length];
  let h = 0;
  for (const c of handle.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PERSON_COLORS[h % PERSON_COLORS.length];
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
      title: 'Sam Patel',
      people: ['sam'],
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
/** The open to-dos whose lines are in these meeting entries (see actions.ts), and the to-dos without them. */
function openActionsOf(d: Data, entries: Entry[]) {
  const ids = new Set(entries.flatMap((e) => [...e.body.matchAll(/<!-- todo:([\w-]+) -->/g)].map((m) => m[1])));
  const going = d.todos.filter((t) => ids.has(t.id) && !t.done);
  return { going, todos: going.length ? d.todos.filter((t) => !going.includes(t)) : d.todos };
}
export const trashNote = (d: Data, id: string): Data => {
  const item = d.notes.find((n) => n.id === id);
  if (!item) return d;
  const { going, todos } = openActionsOf(d, item.entries ?? []);
  return toTrash({ ...d, todos, notes: d.notes.filter((n) => n.id !== id) }, { kind: 'note', item, deletedAt: Date.now(), ...(going.length ? { todos: going } : {}) });
};
export const trashEntry = (d: Data, noteId: string, entryId: string): Data => {
  const note = d.notes.find((n) => n.id === noteId);
  const item = note?.entries?.find((e) => e.id === entryId);
  if (!note || !item) return d;
  const notes = d.notes.map((n) => (n.id === noteId ? { ...n, entries: n.entries!.filter((e) => e.id !== entryId) } : n));
  const { going, todos } = openActionsOf(d, [item]);
  return toTrash({ ...d, todos, notes }, { kind: 'entry', item, noteId, noteTitle: note.title, deletedAt: Date.now(), ...(going.length ? { todos: going } : {}) });
};

/** Put a trashed thing back. An entry whose note is also in the Trash brings the note back with it. */
export function restore(d: Data, id: string): Data {
  const t = d.trash.find((x) => x.item.id === id);
  if (!t) return d;
  let next: Data = { ...d, trash: d.trash.filter((x) => x !== t) };
  // A meeting's actions come back with it (unless one is somehow already there).
  if (t.kind !== 'todo' && t.todos?.length) next = { ...next, todos: [...next.todos, ...t.todos.filter((x) => !next.todos.some((y) => y.id === x.id))] };
  if (t.kind === 'todo') next = { ...next, todos: [...next.todos, t.item] };
  if (t.kind === 'note') {
    // A note whose collection has gone since comes back to Meetings.
    const { collection, ...rest } = t.item;
    const item = collection && collection !== TOP && !(next.collections ?? []).some((c) => c.id === collection) ? rest : t.item;
    next = { ...next, notes: [...next.notes, item] };
  }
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

/**
 * 1:1s are named after their person now ("Maya Okafor"); older ones were "1:1 with Maya Okafor". This renames those
 * when a folder opens. The tag stays as it was (it's kept as the note's own), so to-dos don't change. One whose
 * person can't be found, or whose new name another meeting already has, is left alone.
 */
export function renameOneToOnes(d: Data): Data {
  let changed = false;
  const titles = new Set(d.notes.filter((n) => n.entries).map((n) => n.title.trim().toLowerCase()));
  const notes = d.notes.map((n) => {
    const named = n.entries && /^1[:-]1\s+with\s+(.+)$/i.exec(n.title.trim())?.[1];
    if (!named || (n.people?.length ?? 0) > 1) return n;
    const person = n.people?.length === 1 ? personFor(d.people, n.people[0]) : personFor(d.people, named);
    if (!person || titles.has(person.name.trim().toLowerCase())) return n;
    titles.add(person.name.trim().toLowerCase());
    changed = true;
    return { ...n, title: person.name, actionTag: noteTag(n), people: n.people?.length ? n.people : [person.handle] };
  });
  return changed ? { ...d, notes } : d;
}

// ---- People and @mentions ----

/** "@maya" or "@sam-patel": after a space or the start, beginning with a letter (so emails and "@2pm" aren't mentions). */
export const MENTION_RE = /(^|[\s(])@(\p{L}(?:[\p{L}\d._-]*[\p{L}\d])?)/gu;

/** The @handles in some text, lower-cased, in the order written. */
export const mentionsIn = (text: string) => [...new Set([...text.matchAll(MENTION_RE)].map((m) => m[2].toLowerCase()))];

/** A handle for a new person: their first name ("maya"), else "maya-okafor", else "maya-2"… */
export function handleFor(name: string, taken: Iterable<string>) {
  const used = new Set([...taken].map((h) => h.toLowerCase()));
  const slug = (s: string) =>
    s
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\d]+/gu, '-')
      .replace(/^-+|-+$/g, '');
  const first = slug(name.trim().split(/\s+/)[0] ?? '') || 'person';
  const full = slug(name) || first;
  if (!used.has(first)) return first;
  if (!used.has(full)) return full;
  for (let i = 2; ; i++) if (!used.has(`${first}-${i}`)) return `${first}-${i}`;
}

/** The person a handle (or, for older notes, a full name) refers to. */
export function personFor(people: Person[], ref: string): Person | undefined {
  const r = ref.trim().replace(/^@/, '').toLowerCase();
  return people.find((p) => p.handle.toLowerCase() === r) ?? people.find((p) => p.name.toLowerCase() === r);
}

/** "Maya Okafor" → "MO" */
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/** Adds a person (or returns the one with that name already) and gives back the new data and their handle. */
export function addPerson(d: Data, name: string): { data: Data; person: Person } {
  const existing = d.people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
  if (existing) return { data: d, person: existing };
  const person: Person = { id: uid(), name: name.trim(), handle: handleFor(name, d.people.map((p) => p.handle)), createdAt: Date.now() };
  return { data: { ...d, people: [...d.people, person] }, person };
}

/** Words that don't make it into a meeting's initials. */
const SMALL = new Set(['a', 'an', 'and', 'the', 'of', 'with', 'for', 'to', '1:1', '1-1', 'on', 'in', '&', '+']);

/**
 * How a recurring note shows in the grid. A 1:1 (one person attached, or "1:1 with …") gets that
 * person's initials and colour ("David Smith" → DS); any other meeting the first letters of its
 * first two words ("Engineering leads weekly" → EL), or two letters of a single word.
 */
export function recurringBadge(note: Note, people: Person[]): { text: string; color: string; person?: Person } {
  const named = /^1[:-]1\s+with\s+(.+)$/i.exec(note.title.trim())?.[1];
  const person = (note.people?.length === 1 ? personFor(people, note.people[0]) : undefined) ?? (named ? personFor(people, named) : undefined);
  // One-word names get two letters ("Zara" → ZA), like a one-word meeting.
  const two = (name: string) => (name.trim().split(/\s+/).length > 1 ? initials(name) : name.trim().slice(0, 2).toUpperCase());
  if (person) return { text: two(person.name), color: personColor(person.handle), person };
  if (named) return { text: two(named), color: tagColor(slugTag(named)) };
  const words = note.title.trim().split(/\s+/).filter((w) => w && !SMALL.has(w.toLowerCase()));
  const text = words.length >= 2 ? (words[0][0] + words[1][0]).toUpperCase() : words[0] ? words[0].slice(0, 2).toUpperCase() : '··';
  return { text, color: tagColor(slugTag(note.title) || 'recurring') };
}
