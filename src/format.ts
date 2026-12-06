/**
 * Jot's folder of markdown files, and how its data maps onto them.
 *
 *   <Jot folder>/
 *     todos.md                         every to-do, one task line each
 *     notes/Chat about requirements.md a one-time note (in Meetings)
 *     pages/Ideas.md                   a note in Notes, in no folder
 *     pages/Engineering/               a folder in Notes
 *       _collection.md                   its id, colour and "# Name" (a folder inside one has no colour: it shares it)
 *       Git shortcuts.md                 a note in it
 *       Interviews/                      a folder inside it, as deep as you like, each with its own _collection.md
 *     people/Maya Okafor.md            a person: @maya in to-dos and notes
 *     recurring/1-1 with Sam/          a recurring note (meeting, 1:1…)
 *       _recurring.md                    its title and the #tag its actions carry
 *       2026-11-24.md                    one entry per date ("2026-11-24 2.md" for a second one that day)
 *     scratch/Squad huddle 2026-11-27 10-14.md   a scratch pad saved into a meeting ("for:" its entry's or note's id)
 *     whiteboards/Release plan.excalidraw.md     a whiteboard: "# Title", then Excalidraw's JSON in a ```json block
 *                                                 ("for:" the meeting entry or note it's attached to, if it is)
 *     attachments/                     images, linked from notes as ![](../attachments/photo.png) (../../ from pages/X/…)
 *     .jot/trash.json                  the Trash
 *     .jot/app.json                    Jot's own bits (what's been imported)
 *     .jot/space.json                  this folder as a space: colour, icon, what it hides, how Meetings looks (its name is the folder's)
 *
 * A to-do line:  - [ ] Reply to @sam #platform ! <!-- id:ab12cd34 created:2026-11-21T08:30:00 due:2026-11-27 -->
 * With a time:  … due:2026-11-27T17:00 remind:1d   (notifies 1 day before; without remind:, 1 hour before)
 * A note's or entry's participants:  people: [maya, sam]   (their @handles)
 * Files are plain markdown: edit them anywhere (Obsidian, a text editor) and Jot picks the changes up.
 * Front-matter fields Jot doesn't know are kept as they are.
 */
import { flatTree, TOP } from './folders';
import { COLLECTION_COLORS, FEATURES, SPACE_ICONS, dayKey, uid, type Collection, type Data, type Entry, type Feature, type Note, type Board, type Person, type Scratch, type Space, type SpaceIcon, type Todo, type Trashed } from './store';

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
 * Links to pictures and files in attachments/. In Jot's data they're relative to the folder (`attachments/x.png`);
 * in a file they're relative to that file, as markdown expects: `../attachments/x.png` from notes/,
 * `../../attachments/x.png` from an entry. A dropped PDF is linked the same way: `[offer.pdf](attachments/offer.pdf)`.
 */
const IMAGE_LINK = /(!?\[[^\]]*\]\(<?)(?:\.\.\/)*attachments\//g;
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
  // Notes' folders: a folder each, named after it, inside its parent's folder, with a _collection.md saying what it
  // is (which also keeps an empty folder). Names are made unique among a folder's own folders.
  const pageDir = new Map<string, { dir: string; name: (base: string) => string }>();
  const cols = d.collections ?? [];
  const dirNames = new Map<string, (base: string) => string>();
  const dirIn = (parent: string) => dirNames.get(parent) ?? (dirNames.set(parent, namer()), dirNames.get(parent)!);
  const order = flatTree([...cols].sort((a, b) => a.createdAt - b.createdAt));
  // A folder the tree can't reach (its parents go round in a loop) is still written, at the top.
  const reached = new Set(order.map((o) => o.c.id));
  for (const c of cols) if (!reached.has(c.id)) order.push({ c, depth: 0 });
  for (const { c, depth } of order) {
    const parentDir = depth > 0 && c.parent ? pageDir.get(c.parent)?.dir : undefined;
    const base = parentDir ?? 'pages';
    const dir = `${base}/${dirIn(base)(fileName(c.name, 'Untitled'))}`;
    pageDir.set(c.id, { dir, name: namer() });
    files.set(`${dir}/_collection.md`, writeFrontMatter([['id', c.id], ['color', parentDir ? undefined : c.color], ['created', stamp(c.createdAt)]], c.meta) + `# ${c.name.trim()}\n`);
  }
  // Notes in no folder sit straight in pages/.
  const topPage = { dir: 'pages', name: namer() };
  for (const n of [...d.notes].sort((a, b) => a.createdAt - b.createdAt)) {
    const head = (extra: [string, string | string[] | undefined][]) =>
      writeFrontMatter([['id', n.id], ['created', stamp(n.createdAt)], ['updated', stamp(n.updatedAt)], ...extra], n.meta);
    // A note read from a file Jot didn't name keeps that file (and its lack of a "# Title" line) until it's renamed.
    const kept = n.file && n.file.title === n.title ? n.file : undefined;
    const titleLine = n.title.trim() && kept?.heading !== false ? `# ${n.title.trim()}\n` : '';
    if (n.entries) {
      const dir = `recurring/${folderName(fileName(n.title, 'Untitled'))}`;
      files.set(`${dir}/_recurring.md`, head([['tag', n.actionTag], ['people', n.people], ['repeats', n.repeats]]) + titleLine);
      const entryName = namer();
      for (const e of [...n.entries].sort((a, b) => a.date.localeCompare(b.date) || a.createdAt - b.createdAt)) {
        const body = linksForFile(trimEnd(e.body), 2);
        files.set(
          `${dir}/${entryName(e.date)}.md`,
          writeFrontMatter([['id', e.id], ['created', stamp(e.createdAt)], ['people', e.people]], e.meta) + (body ? `${body}\n` : ''),
        );
      }
    } else {
      const page = !n.entries && n.collection ? (n.collection === TOP ? topPage : pageDir.get(n.collection)) : undefined;
      // Links to pictures are relative to the note's own folder: notes/ is one down, pages/Home/House/ three.
      const body = linksForFile(trimEnd(n.body), page ? page.dir.split('/').length : 1);
      const text = head([['tag', n.actionTag], ['people', n.people]]) + titleLine + (titleLine && body ? '\n' : '') + (body ? `${body}\n` : '');
      if (page) files.set(`${page.dir}/${page.name(kept?.name ?? fileName(n.title, 'Untitled'))}.md`, text);
      else files.set(`notes/${noteName(fileName(n.title, 'Untitled'))}.md`, text);
    }
  }
  // Scratch pads: scratch/<meeting> <date> <time>.md, so they're easy to find by hand; what they belong to is "for:".
  const owners = new Map<string, string>();
  for (const n of d.notes) {
    owners.set(n.id, n.title.trim() || 'Untitled');
    for (const e of n.entries ?? []) owners.set(e.id, n.title.trim() || 'Untitled');
  }
  const scratchName = namer();
  for (const s of [...(d.scratches ?? [])].sort((a, b) => a.createdAt - b.createdAt)) {
    const at = new Date(s.createdAt);
    const when = `${dayKey(at)} ${String(at.getHours()).padStart(2, '0')}-${String(at.getMinutes()).padStart(2, '0')}`;
    const text = trimEnd(s.text);
    files.set(
      `scratch/${scratchName(fileName(`${(s.for && owners.get(s.for)) || 'Scratch'} ${when}`, 'Scratch'))}.md`,
      writeFrontMatter([['id', s.id], ['for', s.for], ['created', stamp(s.createdAt)], ['updated', s.updatedAt ? stamp(s.updatedAt) : undefined]]) + (text ? `${text}\n` : ''),
    );
  }
  // Whiteboards: whiteboards/<title>.excalidraw.md, Excalidraw's own JSON in a code block (as Obsidian's plugin keeps them).
  const boardName = namer();
  for (const b of [...(d.boards ?? [])].sort((x, y) => x.createdAt - y.createdAt)) {
    files.set(
      `whiteboards/${boardName(fileName(b.title, 'Whiteboard'))}.excalidraw.md`,
      writeFrontMatter([['id', b.id], ['for', b.for], ['created', stamp(b.createdAt)], ['updated', stamp(b.updatedAt)]]) +
        `# ${b.title.trim() || 'Whiteboard'}\n\n\`\`\`json\n${b.scene.trim()}\n\`\`\`\n`,
    );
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
  if (d.space) files.set('.jot/space.json', `${JSON.stringify(d.space, null, 1)}\n`);
  return files;
}

// ---- Files → data ----

// A "template:" key from before templates were dropped isn't one of these, so it's kept as it was (meta).
const NOTE_KEYS = ['id', 'created', 'updated', 'tag', 'people', 'repeats'];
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

  // Notes' folders: pages/<folder>/, each note in it a file, and folders inside folders. A folder made by hand,
  // without a _collection.md, still counts: named after the folder, with an id made from its path so it stays the same.
  const collections: Collection[] = [];
  const pageDirs = new Set<string>();
  for (const p of files.keys()) {
    const m = /^pages\/(.+)\/[^/]+\.md$/.exec(p);
    if (!m) continue;
    // The folder, and every folder it's inside (one may hold only folders).
    const parts = m[1].split('/');
    for (let i = 1; i <= parts.length; i++) pageDirs.add(parts.slice(0, i).join('/'));
  }
  const idOfDir = new Map<string, string>();
  const colorOfDir = new Map<string, string>();
  let tops = 0;
  // Shallow first, so a folder's parent is known before it.
  for (const dir of [...pageDirs].sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b))) {
    const fm = readFrontMatter(files.get(`pages/${dir}/_collection.md`) ?? '', ['id', 'color', 'created']);
    const { title } = takeHeading(fm.body);
    const id = String(fm.fields.id || `dir-${dir}`);
    const up = dir.includes('/') ? dir.slice(0, dir.lastIndexOf('/')) : null;
    const own = typeof fm.fields.color === 'string' && fm.fields.color ? fm.fields.color : undefined;
    const color = up ? (colorOfDir.get(up) ?? own ?? COLLECTION_COLORS[0]) : (own ?? COLLECTION_COLORS[tops % COLLECTION_COLORS.length]);
    if (!up) tops++;
    idOfDir.set(dir, id);
    colorOfDir.set(dir, color);
    const parent = up ? idOfDir.get(up) : undefined;
    collections.push({ id, name: (title ?? dir.split('/').pop()!).trim(), color, createdAt: unstamp(fm.fields.created) ?? 0, ...(parent ? { parent } : {}), ...(fm.extra ? { meta: fm.extra } : {}) });
  }
  for (const [path, text] of files) {
    // pages/<folders…>/<note>.md, or pages/<note>.md for a note in no folder.
    const m = /^pages\/(?:(.+)\/)?([^/]+)\.md$/.exec(path);
    if (!m || m[2] === '_collection') continue;
    const nfm = readFrontMatter(text, NOTE_KEYS);
    const { title: t, rest } = takeHeading(nfm.body);
    const created = unstamp(nfm.fields.created) ?? now;
    const title = t ?? untitled(m[2]);
    // A file Jot wouldn't have named this way, or without a "# Title" line, keeps both until the note's renamed.
    const own = fileName(title, 'Untitled') === m[2] && (t !== null || !title);
    notes.push({
      ...(own ? {} : { file: { name: m[2], title, ...(t === null ? { heading: false as const } : {}) } }),
      id: String(nfm.fields.id || uid()),
      title,
      body: linksForData(trimEnd(rest)),
      createdAt: created,
      updatedAt: unstamp(nfm.fields.updated) ?? created,
      collection: m[1] === undefined ? TOP : idOfDir.get(m[1]),
      ...(typeof nfm.fields.tag === 'string' && nfm.fields.tag ? { actionTag: nfm.fields.tag } : {}),
      ...peopleField(nfm.fields.people),
      ...(nfm.extra ? { meta: nfm.extra } : {}),
    });
  }

  collections.sort((a, b) => a.createdAt - b.createdAt || a.name.localeCompare(b.name)); // the order they were made in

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
  const scratches: Scratch[] = [];
  for (const [path, text] of files) {
    if (!/^scratch\/[^/]+\.md$/i.test(path)) continue;
    const fm = readFrontMatter(text, ['id', 'for', 'created', 'updated']);
    const updated = unstamp(fm.fields.updated);
    scratches.push({
      id: String(fm.fields.id || uid()),
      ...(fm.fields.for ? { for: String(fm.fields.for) } : {}),
      createdAt: unstamp(fm.fields.created) ?? now,
      ...(updated ? { updatedAt: updated } : {}),
      text: trimEnd(fm.body),
    });
  }
  scratches.sort((a, b) => a.createdAt - b.createdAt);
  const boards: Board[] = [];
  for (const [path, text] of files) {
    if (!/^whiteboards\/[^/]+\.md$/i.test(path)) continue;
    const fm = readFrontMatter(text, ['id', 'for', 'created', 'updated']);
    const named = /^# (.*)$/m.exec(fm.body)?.[1].trim() ?? path.replace(/^whiteboards\/|(\.excalidraw)?\.md$/gi, '');
    // "# Whiteboard" is what a board without a name of its own is written with (see boardName in boards.ts).
    const title = named === 'Whiteboard' ? '' : named;
    const scene = /```json\r?\n([\s\S]*?)\r?\n```/.exec(fm.body)?.[1] ?? '';
    const createdAt = unstamp(fm.fields.created) ?? now;
    boards.push({ id: String(fm.fields.id || uid()), title, createdAt, updatedAt: unstamp(fm.fields.updated) ?? createdAt, scene, ...(fm.fields.for ? { for: String(fm.fields.for) } : {}) });
  }
  boards.sort((a, b) => a.createdAt - b.createdAt);
  const space = readSpace(files.get('.jot/space.json'));
  return {
    todos,
    notes,
    people,
    trash: Array.isArray(trash) ? trash : [],
    ...(collections.length ? { collections } : {}),
    ...(scratches.length ? { scratches } : {}),
    ...(boards.length ? { boards } : {}),
    ...(importedFrom ? { importedFrom } : {}),
    ...(space ? { space } : {}),
  };
}

/** A folder's .jot/space.json, keeping only what Jot understands (a hand-edited or broken file can't break the app). */
export function readSpace(text: string | null | undefined): Space | undefined {
  if (!text) return undefined;
  try {
    const v = JSON.parse(text) as Record<string, unknown>;
    const s: Space = {};
    if (typeof v.color === 'string' && /^#[0-9a-f]{6}$/i.test(v.color)) s.color = v.color;
    if (typeof v.icon === 'string' && (SPACE_ICONS as readonly string[]).includes(v.icon)) s.icon = v.icon as SpaceIcon;
    if (Array.isArray(v.hide)) s.hide = v.hide.filter((f): f is Feature => FEATURES.some((x) => x.id === f));
    if (v.meetingsPage === true) s.meetingsPage = true;
    return s;
  } catch {
    return undefined;
  }
}

/** True when the folder has nothing of Jot's in it yet. */
export const isEmptyFolder = (files: Files) =>
  ![...files.keys()].some((p) => p === 'todos.md' || p.startsWith('notes/') || p.startsWith('pages/') || p.startsWith('recurring/') || p.startsWith('people/'));
