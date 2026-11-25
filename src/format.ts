/**
 * Jot's folder of markdown files, and how its data maps onto them.
 *
 *   <Jot folder>/
 *     todos.md                         every to-do, one task line each
 *     notes/Lisbon ideas.md            a one-time note
 *     people/Maya Okafor.md            a person: @maya in to-dos and notes
 *     recurring/1-1 with Sam/          a recurring note (meeting, 1:1…)
 *       _recurring.md                    its title and the #tag its actions carry
 *       2026-11-24.md                    one entry per date ("2026-11-24 2.md" for a second one that day)
 *     attachments/                     images, linked from notes as ![](../attachments/photo.png)
 *     .jot/trash.json                  the Trash
 *     .jot/app.json                    Jot's own bits (what's been imported)
 *
 * A to-do line:  - [ ] Reply to @sam #platform ! <!-- id:ab12cd34 created:2026-11-21T08:30:00 due:2026-11-27 -->
 * With a time:  … due:2026-11-27T17:00 remind:1d   (notifies 1 day before; without remind:, 1 hour before)
 * A note's or entry's participants:  people: [maya, sam]   (their @handles)
 * Files are plain markdown: edit them anywhere (Obsidian, a text editor) and Jot picks the changes up.
 * Front-matter fields Jot doesn't know are kept as they are.
 */
import { uid, type Data, type Entry, type Note, type Person, type Todo, type Trashed } from './store';

export type Files = Map<string, string>;

// ---- Small helpers ----

const pad = (n: number) => String(n).padStart(2, '0');
/** Local time as 2026-11-21T08:30:00. */
export function stamp(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
/** 2026-11-21, 2026-11-21T08:30 or 2026-11-21T08:30:00 (local) → ms. */
export function unstamp(s: unknown): number | undefined {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(s ?? ''));
  if (!m) return undefined;
  return new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime();
}

/** A title as a file or folder name: no slashes or colons, nothing macOS or Obsidian chokes on. */
export function fileName(title: string, fallback: string) {
  const name = title
    .replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.]+$/g, '')
    .slice(0, 100)
    .trim();
  return name || fallback;
}

/** Hands out names, adding " 2", " 3"… on a clash. macOS file names ignore case, so this does too. */
function namer() {
  const used = new Set<string>();
  return (base: string) => {
    let name = base;
    for (let i = 2; used.has(name.toLowerCase()); i++) name = `${base} ${i}`;
    used.add(name.toLowerCase());
    return name;
  };
}

// ---- Front matter ----

export type FrontMatter = { fields: Record<string, unknown>; extra: string; body: string };

const unquote = (v: string) => {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) return t.slice(1, -1).replace(/\\"/g, '"');
  return t;
};

/**
 * Reads a `---` block at the top: `key: value`, `key: [a, b]` and `key:` followed by `- item` lines.
 * `known` keys are parsed; every other line is kept verbatim in `extra`, to be written back unchanged.
 */
export function readFrontMatter(text: string, known: string[]): FrontMatter {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  if (!m) return { fields: {}, extra: '', body: text };
  const fields: Record<string, unknown> = {};
  const extra: string[] = [];
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(lines[i]);
    // A key's block: its own line plus the indented / "- " lines under it.
    let j = i + 1;
    while (j < lines.length && /^(\s+|-\s)/.test(lines[j])) j++;
    const block = lines.slice(i, j);
    i = j - 1;
    if (!kv || !known.includes(kv[1])) {
      extra.push(...block);
      continue;
    }
    const [, key, raw] = kv;
    if (raw.trim().startsWith('[')) fields[key] = raw.trim().replace(/^\[|\]$/g, '').split(',').map(unquote).filter(Boolean);
    else if (!raw.trim() && block.length > 1) fields[key] = block.slice(1).map((l) => unquote(l.replace(/^\s*-\s*/, ''))).filter(Boolean);
    else fields[key] = unquote(raw);
  }
  return { fields, extra: extra.join('\n'), body: text.slice(m[0].length) };
}

const yamlValue = (v: string) => (/^[\w./-][\w ./:-]*$/.test(v) && !/:\s/.test(v) && !/^\d+$/.test(v) ? v : JSON.stringify(v));

export function writeFrontMatter(fields: [string, string | string[] | undefined][], extra = '') {
  const lines = fields
    .filter(([, v]) => v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0))
    .map(([k, v]) => (Array.isArray(v) ? `${k}: [${v.map(yamlValue).join(', ')}]` : `${k}: ${yamlValue(v!)}`));
  if (extra.trim()) lines.push(extra.replace(/\s+$/, ''));
  return `---\n${lines.join('\n')}\n---\n`;
}

/**
 * Image links. In Jot's data they're relative to the folder (`attachments/x.png`); in a file they're relative
 * to that file, as markdown expects: `../attachments/x.png` from notes/, `../../attachments/x.png` from an entry.
 */
const IMAGE_LINK = /(!\[[^\]]*\]\(<?)(?:\.\.\/)*attachments\//g;
const linksForFile = (body: string, depth: number) => body.replace(IMAGE_LINK, `$1${'../'.repeat(depth)}attachments/`);
const linksForData = (body: string) => body.replace(IMAGE_LINK, '$1attachments/');

/** Drops one trailing newline, so a body round-trips. */
const trimEnd = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n$/, '');

/** `# Title` as the first line of the body, if there is one. */
function takeHeading(body: string): { title: string | null; rest: string } {
  const m = /^\s*#[ \t]+(.+?)[ \t]*(?:\r?\n|$)/.exec(body);
  if (!m) return { title: null, rest: body };
  return { title: m[1], rest: body.slice(m[0].length).replace(/^\r?\n/, '') };
}

// ---- To-dos ----

const TODO_RE = /^\s*[-*+]\s+\[([ xX/])\]\s?(.*?)\s*(?:<!--(.*?)-->)?\s*$/;

export function todoLine(t: Todo) {
  const meta = [`id:${t.id}`, `created:${stamp(t.createdAt)}`];
  if (t.due) meta.push(`due:${t.due}${t.dueTime ? `T${t.dueTime}` : ''}`);
  if (t.remind) meta.push(`remind:${t.remind}`);
  if (t.done && t.doneAt) meta.push(`done:${stamp(t.doneAt)}`);
  const started = !t.done && t.startedAt !== undefined;
  if (started) meta.push(`started:${stamp(t.startedAt!)}`);
  return `- [${t.done ? 'x' : started ? '/' : ' '}] ${t.title.trim()} <!-- ${meta.join(' ')} -->`;
}

/** A task line → a to-do, or null if the line isn't one. */
export function parseTodoLine(line: string, fallbackTime: number): Todo | null {
  const m = TODO_RE.exec(line);
  if (!m || !m[2].trim()) return null;
  const meta = Object.fromEntries(
    (m[3] ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((p) => [p.slice(0, p.indexOf(':') < 0 ? p.length : p.indexOf(':')), p.slice(p.indexOf(':') + 1)]),
  );
  const done = m[1] === 'x' || m[1] === 'X';
  const started = m[1] === '/';
  return {
    id: meta.id || uid(),
    title: m[2].trim(),
    done,
    doneAt: done ? (unstamp(meta.done) ?? fallbackTime) : undefined,
    ...dueOf(meta.due, meta.remind),
    createdAt: unstamp(meta.created) ?? fallbackTime,
    ...(started ? { startedAt: unstamp(meta.started) ?? unstamp(meta.created) ?? fallbackTime } : {}),
  };
}

/** `due:` (a day, maybe with a time) and `remind:`. A reminder saved as a time (an early build of reminders) becomes the due time. */
function dueOf(due: string | undefined, remind: string | undefined): Pick<Todo, 'due' | 'dueTime' | 'remind'> {
  const d = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?$/.exec(due ?? '');
  const old = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(remind ?? '');
  const out: Pick<Todo, 'due' | 'dueTime' | 'remind'> = { due: d?.[1] };
  if (d?.[2]) out.dueTime = d[2];
  if (old && !out.dueTime) Object.assign(out, { due: old[1], dueTime: old[2], remind: 'at' });
  else if (REMINDS.includes(remind ?? '')) out.remind = remind;
  return out;
}
const REMINDS = ['at', '10m', '1h', '1d', 'nudge', 'off'];

// ---- Data → files ----

export function toFiles(d: Data): Files {
  const files: Files = new Map();
  files.set('todos.md', `# To-Dos\n\n${d.todos.map(todoLine).join('\n')}${d.todos.length ? '\n' : ''}`);

  const noteName = namer();
  const folderName = namer();
  for (const n of [...d.notes].sort((a, b) => a.createdAt - b.createdAt)) {
    const head = (extra: [string, string | string[] | undefined][]) =>
      writeFrontMatter([['id', n.id], ['created', stamp(n.createdAt)], ['updated', stamp(n.updatedAt)], ...extra], n.meta);
    const titleLine = n.title.trim() ? `# ${n.title.trim()}\n` : '';
    if (n.entries) {
      const dir = `recurring/${folderName(fileName(n.title, 'Untitled'))}`;
      files.set(`${dir}/_recurring.md`, head([['tag', n.actionTag], ['people', n.people], ['template', n.template], ['repeats', n.repeats]]) + titleLine);
      const entryName = namer();
      for (const e of [...n.entries].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)) {
        const body = linksForFile(trimEnd(e.body), 2);
        files.set(
          `${dir}/${entryName(e.date)}.md`,
          writeFrontMatter([['id', e.id], ['created', stamp(e.createdAt)], ['people', e.people]], e.meta) + (body ? `${body}\n` : ''),
        );
      }
    } else {
      const body = linksForFile(trimEnd(n.body), 1);
      const text = head([['tag', n.actionTag], ['people', n.people]]) + titleLine + (titleLine && body ? '\n' : '') + (body ? `${body}\n` : '');
      files.set(`notes/${noteName(fileName(n.title, 'Untitled'))}.md`, text);
    }
  }
  const personName = namer();
  for (const p of [...d.people].sort((a, b) => a.createdAt - b.createdAt)) {
    const details = trimEnd(p.details ?? '');
    files.set(
      `people/${personName(fileName(p.name, 'Someone'))}.md`,
      writeFrontMatter([['id', p.id], ['handle', p.handle], ['created', stamp(p.createdAt)]], p.meta) + `# ${p.name.trim()}\n` + (details ? `\n${details}\n` : ''),
    );
  }
  files.set('.jot/trash.json', `${JSON.stringify(d.trash, null, 1)}\n`);
  files.set('.jot/app.json', `${JSON.stringify({ importedFrom: d.importedFrom }, null, 1)}\n`);
  return files;
}

// ---- Files → data ----

const NOTE_KEYS = ['id', 'created', 'updated', 'tag', 'people', 'template', 'repeats'];
/** A participants field as a list of handles (one written as "maya" or "[maya, sam]"). */
const peopleField = (v: unknown) => {
  const list = (Array.isArray(v) ? v : typeof v === 'string' && v.trim() ? [v] : []).map((x) => String(x).trim().replace(/^@/, '')).filter(Boolean);
  return list.length ? { people: list } : {};
};

export function fromFiles(files: Files): Data {
  const now = Date.now();
  const todos: Todo[] = [];
  const seen = new Set<string>();
  for (const line of (files.get('todos.md') ?? '').split(/\r?\n/)) {
    const t = parseTodoLine(line, now);
    if (!t) continue;
    if (seen.has(t.id)) t.id = uid(); // a line copied by hand
    seen.add(t.id);
    todos.push(t);
  }

  const notes: Note[] = [];
  const untitled = (name: string) => (/^untitled( \d+)?$/i.test(name) ? '' : name);
  for (const [path, text] of files) {
    const one = /^notes\/([^/]+)\.md$/i.exec(path);
    if (!one) continue;
    const fm = readFrontMatter(text, NOTE_KEYS);
    const { title, rest } = takeHeading(fm.body);
    const created = unstamp(fm.fields.created) ?? now;
    notes.push({
      id: String(fm.fields.id || uid()),
      title: title ?? untitled(one[1]),
      body: linksForData(trimEnd(rest)),
      createdAt: created,
      updatedAt: unstamp(fm.fields.updated) ?? created,
      ...(typeof fm.fields.tag === 'string' && fm.fields.tag ? { actionTag: fm.fields.tag } : {}),
      ...peopleField(fm.fields.people),
      ...(fm.extra ? { meta: fm.extra } : {}),
    });
  }

  // Recurring notes: one folder each. A folder made by hand, with only dated files, still counts.
  const dirs = new Set([...files.keys()].map((p) => /^recurring\/([^/]+)\//.exec(p)?.[1]).filter(Boolean) as string[]);
  for (const dir of dirs) {
    const fm = readFrontMatter(files.get(`recurring/${dir}/_recurring.md`) ?? '', NOTE_KEYS);
    const { title } = takeHeading(fm.body);
    const entries: Entry[] = [];
    for (const [path, text] of files) {
      const m = new RegExp(`^recurring/${dir.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/(\\d{4}-\\d{2}-\\d{2})[^/]*\\.md$`).exec(path);
      if (!m) continue;
      const efm = readFrontMatter(text, ['id', 'created', 'people']);
      entries.push({
        id: String(efm.fields.id || uid()),
        date: m[1],
        body: linksForData(trimEnd(efm.body)),
        createdAt: unstamp(efm.fields.created) ?? unstamp(m[1]) ?? now,
        ...peopleField(efm.fields.people),
        ...(efm.extra ? { meta: efm.extra } : {}),
      });
    }
    entries.sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
    const created = unstamp(fm.fields.created) ?? (entries.length ? Math.min(...entries.map((e) => e.createdAt)) : now);
    notes.push({
      id: String(fm.fields.id || uid()),
      title: title ?? untitled(dir),
      body: '',
      entries,
      createdAt: created,
      updatedAt: unstamp(fm.fields.updated) ?? created,
      ...(typeof fm.fields.tag === 'string' && fm.fields.tag ? { actionTag: fm.fields.tag } : {}),
      ...(typeof fm.fields.template === 'string' && fm.fields.template ? { template: fm.fields.template } : {}),
      ...(typeof fm.fields.repeats === 'string' && fm.fields.repeats ? { repeats: fm.fields.repeats } : {}),
      ...peopleField(fm.fields.people),
      ...(fm.extra ? { meta: fm.extra } : {}),
    });
  }

  // People: people/<Name>.md, named by their "# Name" heading (else the file name).
  const people: Person[] = [];
  for (const [path, text] of files) {
    const m = /^people\/([^/]+)\.md$/i.exec(path);
    if (!m) continue;
    const fm = readFrontMatter(text, ['id', 'handle', 'created']);
    const { title, rest } = takeHeading(fm.body);
    const name = (title ?? m[1]).trim();
    const handle = typeof fm.fields.handle === 'string' && fm.fields.handle.trim() ? fm.fields.handle.trim().replace(/^@/, '') : '';
    people.push({
      id: String(fm.fields.id || uid()),
      name,
      handle: handle || name.split(/\s+/)[0].toLowerCase(),
      createdAt: unstamp(fm.fields.created) ?? now,
      ...(trimEnd(rest).trim() ? { details: trimEnd(rest).replace(/^\n+/, '') } : {}),
      ...(fm.extra ? { meta: fm.extra } : {}),
    });
  }

  let trash: Trashed[] = [];
  let importedFrom: string | undefined;
  try {
    trash = JSON.parse(files.get('.jot/trash.json') ?? '[]');
  } catch {
    /* a broken trash file: start with an empty Trash */
  }
  try {
    importedFrom = JSON.parse(files.get('.jot/app.json') ?? '{}').importedFrom;
  } catch {
    /* ignore */
  }
  return { todos, notes, people, trash: Array.isArray(trash) ? trash : [], ...(importedFrom ? { importedFrom } : {}) };
}

/** True when the folder has nothing of Jot's in it yet. */
export const isEmptyFolder = (files: Files) =>
  ![...files.keys()].some((p) => p === 'todos.md' || p.startsWith('notes/') || p.startsWith('recurring/') || p.startsWith('people/'));
