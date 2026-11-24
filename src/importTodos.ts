/**
 * Brings in a folder from the old Todos app. That folder is only read, never changed.
 *
 *   todos.md                        → to-dos
 *   - [ ] lines in any note          → to-dos, tagged with the note's #tag so they show in its Actions
 *   notes/ with type 1:1             → one recurring note per person ("1:1 with Maya Okafor"), a dated entry each
 *   series/<name>/ (+ dated files)   → a recurring note, an entry per session
 *   series/<name>.md (single file)   → a recurring note; notes with `series: <name>` are its entries
 *   other notes/                     → one-time notes
 *   people/                          → people (@handles), their details kept
 *   a note's people / present        → its participants (people made for names not in people/)
 *   wins/                            → one-time notes tagged #wins
 *   images the notes link to         → copied into Jot's attachments/ (`images` lists what to copy)
 *
 * Nothing is lost: front-matter fields Jot doesn't use (a person's role and start date, a win's
 * category and dimensions, a meeting's people…) are kept in each note's front matter as written,
 * and the useful ones are also shown as a line at the top of the note.
 *
 * Ids come from the old file paths, so importing again skips what's already here.
 */
import { parseTodoLine, readFrontMatter, unstamp } from './format';
import { dayKey, handleFor, slugTag, todoTags, type Data, type Entry, type Note, type Person, type Todo } from './store';

type OldFile = { path: string; text: string };

/** A short stable id from a string (FNV-1a). */
function hashId(s: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

/** `sam-patel` → `Sam Patel`; `Joe` stays `Joe`. */
const personName = (ref: string) => (ref.includes(' ') ? ref : ref.split('-').map((w) => (w ? w[0].toUpperCase() + w.slice(1) : w)).join(' '));
const asList = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === 'string' && v ? [v] : []);
const isOneOne = (t: unknown) => t === '1:1' || t === 'one-on-one';
const FIELDS = [
  'title', 'name', 'type', 'people', 'present', 'attendees', 'members', 'created', 'date', 'series',
  'job', 'role', 'team', 'email', 'relationship', 'reports_to_me', 'start_date',
  'number', 'scope', 'skills', 'dimensions', 'size', 'category', 'area', 'code',
];

/** The images one file links to, rewritten to Jot's attachments/; `copy` collects [old path, new path] pairs. */
function relinkImages(body: string, filePath: string, copy: Map<string, string>) {
  const dir = filePath.split('/').slice(0, -1);
  const target = (name: string) => `attachments/${name.replace(/[\\/:*?"<>|#^[\]]/g, '-')}`;
  const add = (from: string) => {
    const name = from.split('/').pop()!;
    const to = copy.get(from) ?? target(name);
    copy.set(from, to);
    return to;
  };
  const md = body.replace(/!\[([^\]]*)\]\(<?([^)>\s]+)>?\)/g, (all, alt: string, url: string) => {
    if (/^[a-z]+:/i.test(url)) return all; // web or data: images stay as they are
    const parts = [...dir];
    for (const p of decodeURI(url).split('/')) p === '..' ? parts.pop() : p !== '.' && parts.push(p);
    return `![${alt}](${encodeURI(add(parts.join('/')))})`;
  });
  // Obsidian embeds: ![[photo.png]] — looked for in attachments/ (the old app's folder for them).
  return md.replace(/!\[\[([^\]|]+\.(?:png|jpe?g|gif|webp|heic|svg))(?:\|[^\]]*)?\]\]/gi, (_, name: string) => `![](${encodeURI(add(name.includes('/') ? name : `attachments/${name}`))})`);
}

type Parsed = OldFile & {
  fm: Record<string, unknown>;
  heading: string | null;
  body: string;
  todos: Todo[];
  created: number;
  date: string;
  /** The old front matter Jot has no field for, kept as written. */
  meta: string;
};

/** Front-matter lines Jot doesn't map to its own fields: kept on the note so nothing is lost. */
function keptMeta(f: OldFile): string {
  const area = f.path.split('/')[0];
  // A person's `title` is their job title (kept); everywhere else it becomes the note's title.
  const used = ['id', 'created', 'updated', 'tag', 'series', 'people', 'present', area === 'people' ? 'name' : 'title', ...(area === 'people' ? [] : ['name'])];
  return readFrontMatter(f.text, used).extra;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** 2026-12-01 → 01/12/2026 */
const shown = (day: string) => (/^\d{4}-\d{2}-\d{2}/.test(day) ? `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}` : day);
/** 2026-11-30 + 3 months → 2027-02-28 (the last day when the month is shorter). */
function addMonths(day: string, months: number) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(y, m - 1 + months + 1, 0).getDate();
  const t = new Date(y, m - 1 + months, Math.min(d, last));
  return `${t.getFullYear()}-${pad2(t.getMonth() + 1)}-${pad2(t.getDate())}`;
}
/** "[[Technical hiring]]" → "Technical hiring" */
const unlink = (v: unknown) => String(v ?? '').replace(/^\[\[(?:[^\]|]*\|)?([^\]]*)\]\]$/, '$1').trim();
const SIZES: Record<string, string> = { '1': 'Standard', '2': 'Significant', '3': 'Large' };
const RELATIONSHIPS: Record<string, string> = { peer: 'Peer', manager: 'You report to them', other: '' };

/** The line under a person's name: job, team, email; then how you work together and, for a report, probation. */
function personDetails(fm: Record<string, unknown>): string {
  const job = [fm.job, fm.title, fm.role].find((x) => typeof x === 'string' && x.trim());
  const lines = [[job, fm.team, fm.email].filter((x) => typeof x === 'string' && x).join(' · ')];
  const start = /^\d{4}-\d{2}-\d{2}/.exec(String(fm.start_date ?? ''))?.[0];
  if (fm.reports_to_me === true || fm.reports_to_me === 'true' || fm.relationship === 'report') {
    const parts = ['Reports to you'];
    if (start) {
      const end = addMonths(start, 3);
      const [a, b] = [start, end].map((k) => new Date(+k.slice(0, 4), +k.slice(5, 7) - 1, +k.slice(8, 10)).getTime());
      const mid = new Date(a + Math.round((b - a) / 86_400_000 / 2) * 86_400_000);
      const midKey = `${mid.getFullYear()}-${pad2(mid.getMonth() + 1)}-${pad2(mid.getDate())}`;
      parts.push(`started ${shown(start)}`, `probation check-in ${shown(midKey)}`, `end of probation ${shown(end)}`);
    }
    lines.push(parts.join(' · '));
  } else if (typeof fm.relationship === 'string' && RELATIONSHIPS[fm.relationship]) lines.push(RELATIONSHIPS[fm.relationship]);
  return lines.filter(Boolean).join('\n');
}

/** The lines under a win's title: size, scope, category › area; then dimensions and skills. */
function winDetails(fm: Record<string, unknown>): string {
  const where = [unlink(fm.category), unlink(fm.area)].filter(Boolean).join(' › ');
  const first = [SIZES[String(fm.size ?? '')], fm.scope, where, fm.code].filter((x) => typeof x === 'string' && x).join(' · ');
  const second = [asList(fm.dimensions).join(', '), asList(fm.skills).join(', ')].filter(Boolean).join(' · ');
  return [first, second].filter(Boolean).join('\n');
}

/** Everyone a note lists, as full names ("sam-patel" → "Sam Patel"). */
const namesIn = (fm: Record<string, unknown>) => [...asList(fm.people), ...asList(fm.present)].map(personName).filter((n, i, a) => n && a.indexOf(n) === i);

function parse(f: OldFile, copy: Map<string, string>): Parsed {
  const { fields, body } = readFrontMatter(f.text, FIELDS);
  const fileDate = /(\d{4}-\d{2}-\d{2})/.exec(f.path.split('/').pop() ?? '')?.[1];
  const created = unstamp(fields.created) ?? unstamp(fields.date) ?? unstamp(fileDate) ?? Date.now();
  const date = fileDate && f.path.startsWith('series/') ? fileDate : dayKey(new Date(created));
  const lines = body.replace(/\r\n/g, '\n').split('\n');
  const todos: Todo[] = [];
  const kept: string[] = [];
  let heading: string | null = null;
  let fenced = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const t = !fenced && parseTodoLine(line, created);
    if (t) {
      // Obsidian Tasks emoji dates and priority, if the line used them.
      const due = /📅\s*(\d{4}-\d{2}-\d{2})/u.exec(t.title)?.[1];
      const doneOn = /✅\s*(\d{4}-\d{2}-\d{2})/u.exec(t.title)?.[1];
      const prio = /🔺/u.test(t.title) ? ' !!' : /⏫/u.test(t.title) ? ' !' : '';
      t.title = t.title.replace(/[📅➕✅⏳🛫]️?\s*\d{4}-\d{2}-\d{2}/gu, '').replace(/[🔺⏫🔼🔽⏬]️?/gu, '').replace(/\s+/g, ' ').trim() + prio;
      // `@fri`-style dates the old app hadn't moved into the comment yet are left in the text.
      if (due && !t.due) t.due = due;
      if (doneOn && t.done) t.doneAt = unstamp(doneOn);
      // A line without an id gets one from where it is, so a second import recognises it.
      if (!/(^|\s)id:\S/.test(line.split('<!--')[1] ?? '')) t.id = hashId(`${f.path}#${t.title}`);
      todos.push(t);
      continue;
    }
    if (heading === null && !kept.some((l) => l.trim()) && /^#\s+/.test(line)) {
      heading = line.replace(/^#\s+/, '').trim();
      continue;
    }
    kept.push(line);
  }
  return { ...f, fm: fields, heading, body: relinkImages(tidy(kept.join('\n')), f.path, copy), todos, created, date, meta: keptMeta(f) };
}

/** Drops headings left with nothing under them (an emptied "## Actions", unused template sections). */
function tidy(body: string) {
  const lines = body.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^#{1,6}\s/.test(lines[i])) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim()) j++;
      if (j >= lines.length || /^#{1,6}\s/.test(lines[j])) {
        i = j - 1;
        continue;
      }
    }
    out.push(lines[i]);
  }
  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const titleOf = (p: Parsed) => {
  const t = typeof p.fm.title === 'string' && p.fm.title.trim() ? p.fm.title.trim() : typeof p.fm.name === 'string' && p.fm.name.trim() ? p.fm.name.trim() : p.heading;
  if (t) return t;
  const name = (p.path.split('/').pop() ?? '').replace(/\.md$/, '').replace(/^\d{4}-\d{2}-\d{2}\s*/, '');
  return /^untitled( \d+)?$/i.test(name) ? '' : name;
};

/** Gives a to-do the tag, unless it already has it. */
const withTag = (t: Todo, tag: string) => (tag && !todoTags(t).includes(tag) ? { ...t, title: `${t.title} #${tag}` } : t);

export function importOld(files: OldFile[], existing: Person[] = []): { todos: Todo[]; notes: Note[]; people: Person[]; images: [string, string][] } {
  const copy = new Map<string, string>();
  const parsed = files.filter((f) => f.path.endsWith('.md')).map((f) => parse(f, copy));
  const todos: Todo[] = [];
  const notes: Note[] = [];

  // People first: people/ files, then anyone a note names who isn't one. Matched by name.
  const people: Person[] = [];
  const known = () => [...existing, ...people];
  const handleOf = (name: string, from?: Parsed): string => {
    const n = name.trim();
    const found = known().find((p) => p.name.toLowerCase() === n.toLowerCase());
    if (found) return found.handle;
    const person: Person = {
      id: hashId(`person:${from?.path ?? n.toLowerCase()}`),
      name: n,
      handle: handleFor(n, known().map((p) => p.handle)),
      createdAt: from?.created ?? Date.now(),
    };
    people.push(person);
    return person.handle;
  };
  for (const p of parsed.filter((p) => p.path.startsWith('people/'))) {
    const name = typeof p.fm.name === 'string' && p.fm.name.trim() ? p.fm.name.trim() : titleOf(p);
    if (!name) continue;
    const handle = handleOf(name, p);
    const person = people.find((x) => x.handle === handle);
    if (person) {
      person.details = [personDetails(p.fm), p.body].filter(Boolean).join('\n\n') || undefined;
      if (p.meta) person.meta = p.meta;
    }
    // To-dos written in a person's file: kept, tagged with them so they're easy to find.
    todos.push(...p.todos.map((t) => withTag(t, slugTag(handle))));
  }
  const participants = (p: Parsed) => {
    const handles = namesIn(p.fm).map((n) => handleOf(n));
    return handles.length ? { people: handles } : {};
  };
  const entryOf = (p: Parsed, seriesTitle = ''): Entry => {
    // A session written as its own note keeps its name ("Catch up") and who was there.
    const own = p.path.startsWith('notes/') ? titleOf(p) : '';
    const name = own && own.toLowerCase() !== seriesTitle.toLowerCase() ? `**${own}**` : '';
    const body = [name, p.body].filter(Boolean).join('\n\n');
    return { id: hashId(`entry:${p.path}`), date: p.date, body, createdAt: p.created, ...participants(p), ...(p.meta ? { meta: p.meta } : {}) };
  };
  const recurring = (key: string, title: string, tag: string, members: Parsed[], extraEntries: Entry[] = [], meta = '', regulars: string[] = []): Note => {
    const entries = [...members.map((m) => entryOf(m, title)), ...extraEntries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    members.forEach((m) => todos.push(...m.todos.map((t) => withTag(t, tag))));
    const times = entries.map((e) => e.createdAt);
    return {
      id: hashId(`recurring:${key}`),
      title,
      body: '',
      entries,
      actionTag: tag,
      createdAt: times.length ? Math.min(...times) : Date.now(),
      updatedAt: times.length ? Math.max(...times) : Date.now(),
      ...(meta ? { meta } : {}),
      ...(regulars.length ? { people: regulars } : {}),
    };
  };
  const used = new Set<Parsed>();

  // todos.md
  for (const p of parsed.filter((p) => p.path === 'todos.md')) {
    todos.push(...p.todos);
    used.add(p);
  }

  // Recurring meetings: series/<name>/_series.md with its dated sessions, or a single series/<name>.md.
  for (const s of parsed.filter((p) => /^series\/[^/]+\/_series\.md$/.test(p.path) || /^series\/[^/]+\.md$/.test(p.path))) {
    used.add(s);
    const folder = s.path.endsWith('/_series.md') ? s.path.replace(/_series\.md$/, '') : null;
    const title = titleOf(s) || 'Meeting';
    const sessions = parsed.filter(
      (p) => p !== s && (folder ? p.path.startsWith(folder) : p.path.startsWith('notes/') && (p.fm.series === title || p.fm.series === s.fm.name)),
    );
    sessions.forEach((p) => used.add(p));
    const tag = folder ? folder.split('/')[1] : slugTag(title);
    // A single-file series may have its own notes written in it: that's an entry too.
    const own = !folder && s.body ? [entryOf(s, title)] : [];
    todos.push(...s.todos.map((t) => withTag(t, tag)));
    const regulars = [...asList(s.fm.attendees), ...asList(s.fm.members)].map(personName).map((n) => handleOf(n));
    notes.push(recurring(s.path, title, slugTag(tag), sessions, own, s.meta, regulars));
  }

  // 1:1s: every 1:1 note with the same person becomes one recurring note.
  const byPerson = new Map<string, Parsed[]>();
  for (const p of parsed.filter((p) => !used.has(p) && p.path.startsWith('notes/') && isOneOne(p.fm.type) && asList(p.fm.people).length)) {
    const who = personName(asList(p.fm.people)[0]);
    byPerson.set(who.toLowerCase(), [...(byPerson.get(who.toLowerCase()) ?? []), p]);
    used.add(p);
  }
  for (const [key, list] of byPerson) {
    const who = personName(asList(list[0].fm.people)[0]);
    // The old app linked a person's to-dos by first name: #maya for 1:1s with Maya Okafor.
    notes.push(recurring(`1:1:${key}`, `1:1 with ${who}`, slugTag(who.split(' ')[0]), list, [], '', [handleOf(who)]));
  }

  // Everything else: one-time notes. People and wins get a tag so they're easy to find.
  for (const p of parsed.filter((p) => !used.has(p) && /^(notes|wins)\//.test(p.path))) {
    const area = p.path.split('/')[0];
    // A person's `title` is their job title, so they're named by `name`. A win keeps its number: "02 Built the gateway".
    const num = area === 'wins' ? String(p.fm.number ?? /^(\d+b?) /.exec(p.path.split('/').pop() ?? '')?.[1] ?? '').trim() : '';
    const title = area === 'people' && typeof p.fm.name === 'string' ? p.fm.name : `${num ? `${num} ` : ''}${titleOf(p)}`;
    const details = area === 'wins' ? winDetails(p.fm) : '';
    const tagLine = area === 'notes' ? '' : `#${area}`;
    const body = [details, p.body, tagLine].filter(Boolean).join('\n\n');
    const tag = slugTag(title);
    todos.push(...p.todos.map((t) => withTag(t, tag)));
    notes.push({
      id: hashId(`note:${p.path}`),
      title,
      body,
      createdAt: p.created,
      updatedAt: p.created,
      ...(p.todos.length ? { actionTag: tag } : {}),
      ...participants(p),
      ...(p.meta ? { meta: p.meta } : {}),
    });
  }
  return { todos, notes, people, images: [...copy] };
}

/** Adds what's new to the data. Anything already imported (same id) is left as it is. */
export function mergeImport(d: Data, add: { todos: Todo[]; notes: Note[]; people?: Person[] }, from: string): { data: Data; todos: number; notes: number } {
  const haveTodo = new Set([...d.todos, ...d.trash.filter((x) => x.kind === 'todo').map((x) => x.item as Todo)].map((t) => t.id));
  const haveNote = new Set([...d.notes, ...d.trash.filter((x) => x.kind === 'note').map((x) => x.item as Note)].map((n) => n.id));
  const todos = add.todos.filter((t) => !haveTodo.has(t.id) && (haveTodo.add(t.id), true));
  const notes = add.notes.filter((n) => !haveNote.has(n.id));
  const havePerson = new Set(d.people.flatMap((p) => [p.id, p.name.toLowerCase()]));
  const people = (add.people ?? []).filter((p) => !havePerson.has(p.id) && !havePerson.has(p.name.toLowerCase()));
  return {
    data: { ...d, todos: [...d.todos, ...todos], notes: [...d.notes, ...notes], people: [...d.people, ...people], importedFrom: from },
    todos: todos.length,
    notes: notes.length,
  };
}
