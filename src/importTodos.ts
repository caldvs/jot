/**
 * Brings in a folder from the old Todos app. That folder is only read, never changed.
 *
 *   todos.md                        → to-dos
 *   - [ ] lines in any note          → to-dos, tagged with the note's #tag so they show in its Actions
 *   notes/ with type 1:1             → one recurring note per person ("1:1 with Maya Okafor"), a dated entry each
 *   series/<name>/ (+ dated files)   → a recurring note, an entry per session
 *   series/<name>.md (single file)   → a recurring note; notes with `series: <name>` are its entries
 *   other notes/                     → one-time notes
 *   people/, wins/                   → one-time notes tagged #people / #wins
 *   images the notes link to         → copied into Jot's attachments/ (`images` lists what to copy)
 *
 * Ids come from the old file paths, so importing again skips what's already here.
 */
import { parseTodoLine, readFrontMatter, unstamp } from './format';
import { dayKey, slugTag, todoTags, type Data, type Entry, type Note, type Todo } from './store';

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
const FIELDS = ['title', 'name', 'type', 'people', 'present', 'attendees', 'members', 'created', 'date', 'series', 'job', 'team', 'email', 'number', 'scope', 'skills', 'dimensions', 'size'];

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

type Parsed = OldFile & { fm: Record<string, unknown>; heading: string | null; body: string; todos: Todo[]; created: number; date: string };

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
  return { ...f, fm: fields, heading, body: relinkImages(tidy(kept.join('\n')), f.path, copy), todos, created, date };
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

export function importOld(files: OldFile[]): { todos: Todo[]; notes: Note[]; images: [string, string][] } {
  const copy = new Map<string, string>();
  const parsed = files.filter((f) => f.path.endsWith('.md')).map((f) => parse(f, copy));
  const todos: Todo[] = [];
  const notes: Note[] = [];
  const entryOf = (p: Parsed): Entry => ({ id: hashId(`entry:${p.path}`), date: p.date, body: p.body, createdAt: p.created });
  const recurring = (key: string, title: string, tag: string, members: Parsed[], extraEntries: Entry[] = []): Note => {
    const entries = [...members.map(entryOf), ...extraEntries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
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
    const own = !folder && s.body ? [entryOf(s)] : [];
    todos.push(...s.todos.map((t) => withTag(t, tag)));
    notes.push(recurring(s.path, title, slugTag(tag), sessions, own));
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
    notes.push(recurring(`1:1:${key}`, `1:1 with ${who}`, slugTag(who.split(' ')[0]), list));
  }

  // Everything else: one-time notes. People and wins get a tag so they're easy to find.
  for (const p of parsed.filter((p) => !used.has(p) && /^(notes|people|wins)\//.test(p.path))) {
    const area = p.path.split('/')[0];
    // A person's `title` is their job title, so they're named by `name`.
    const title = area === 'people' && typeof p.fm.name === 'string' ? p.fm.name : titleOf(p);
    const details =
      area === 'people'
        ? [p.fm.job ?? p.fm.title, p.fm.team, p.fm.email].filter((x) => typeof x === 'string' && x).join(' · ')
        : area === 'wins'
          ? [p.fm.scope, ...asList(p.fm.skills)].filter((x) => typeof x === 'string' && x).join(' · ')
          : '';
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
    });
  }
  return { todos, notes, images: [...copy] };
}

/** Adds what's new to the data. Anything already imported (same id) is left as it is. */
export function mergeImport(d: Data, add: { todos: Todo[]; notes: Note[] }, from: string): { data: Data; todos: number; notes: number } {
  const haveTodo = new Set([...d.todos, ...d.trash.filter((x) => x.kind === 'todo').map((x) => x.item as Todo)].map((t) => t.id));
  const haveNote = new Set([...d.notes, ...d.trash.filter((x) => x.kind === 'note').map((x) => x.item as Note)].map((n) => n.id));
  const todos = add.todos.filter((t) => !haveTodo.has(t.id) && (haveTodo.add(t.id), true));
  const notes = add.notes.filter((n) => !haveNote.has(n.id));
  return { data: { ...d, todos: [...d.todos, ...todos], notes: [...d.notes, ...notes], importedFrom: from }, todos: todos.length, notes: notes.length };
}
