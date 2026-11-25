/**
 * Templates: ready-made outlines for a note or a meeting entry (a 1:1, a retro, an incident write-up…).
 * Insert one from the bar at the top of a note, by typing / at the start of a line, or from ⌘K.
 * A recurring note can also start each new entry from one (Note.template).
 *
 * Your own templates are markdown files in the Jot folder's templates/ folder: the file name is the
 * template's name, and an optional `group: …` line in front matter files it under a heading.
 * A built-in template you've edited is a file there too, with `replaces: <its id>`, so it keeps its id
 * (and the meetings that use it get your version). Built-ins you've deleted are listed in
 * templates/_hidden.md. Manage them all on the Templates page (TemplatesView).
 * In a template, {date} becomes the date ("Tuesday 24 November") and {cursor} is where typing starts.
 */
import { useSyncExternalStore } from 'react';
import type { EditorView } from '@codemirror/view';
import { readFrontMatter, type Files } from './format';
import { folder } from './folder';

export type Template = {
  id: string;
  name: string;
  group: string;
  body: string;
  /** Yours: a file in templates/ (a new one, or your edit of a built-in). */
  own?: boolean;
  /** One that comes with Jot (edited or not). */
  builtIn?: boolean;
  /** Its file, for your own. */
  file?: string;
};

const BUILT_IN: Template[] = [
  // ---- 1:1s ----
  {
    id: '1-1-weekly',
    group: '1:1s',
    name: '1:1 check-in',
    body: `## How are things
{cursor}

## Wins since last time
-

## Stuck on / worried about
-

## Priorities this week
-

## Feedback (both ways)
-

## Follow-ups
- [ ] `,
  },
  {
    id: '1-1-career',
    group: '1:1s',
    name: '1:1 career & growth',
    body: `## Where they want to be in a year
{cursor}

## What's going well
-

## Skills to grow
-

## Opportunities coming up
-

## What I'll do to help
- [ ] `,
  },
  {
    id: '1-1-first',
    group: '1:1s',
    name: 'First 1:1',
    body: `## About them
{cursor}

## How they like to work
- Feedback:
- Communication:
- Focus time:

## What they want from these 1:1s
-

## First 30 days
-

## Agreed
- Cadence:
- [ ] `,
  },
  {
    id: '1-1-skip',
    group: '1:1s',
    name: 'Skip-level',
    body: `## How's the team
{cursor}

## What's slowing you down
-

## What would you change
-

## Anything you'd like me to know
-

## Follow-ups
- [ ] `,
  },
  {
    id: '1-1-review',
    group: '1:1s',
    name: 'Performance review prep',
    body: `## Period
{cursor}

## Impact
-

## Strengths
-

## Growth areas
-

## Evidence and examples
-

## Goals for next period
- `,
  },
  // ---- Meetings ----
  {
    id: 'standup',
    group: 'Meetings',
    name: 'Stand-up',
    body: `## Yesterday
- {cursor}

## Today
-

## Blockers
- `,
  },
  {
    id: 'team-sync',
    group: 'Meetings',
    name: 'Team sync',
    body: `## Updates
- {cursor}

## Discussion
-

## Decisions
-

## Actions
- [ ] `,
  },
  {
    id: 'sprint-planning',
    group: 'Meetings',
    name: 'Sprint planning',
    body: `## Sprint goal
{cursor}

## Capacity
- Away:
- On call:

## Committed
- [ ]

## Stretch
- [ ]

## Risks and dependencies
- `,
  },
  {
    id: 'retro',
    group: 'Meetings',
    name: 'Retro',
    body: `## Went well
- {cursor}

## Didn't go well
-

## Puzzles and questions
-

## We'll try
- [ ] `,
  },
  {
    id: 'design-review',
    group: 'Meetings',
    name: 'Design review',
    body: `## What's being reviewed
{cursor}

## Context and goals
-

## Feedback
-

## Open questions
-

## Decisions
-

## Next steps
- [ ] `,
  },
  {
    id: 'interview-debrief',
    group: 'Meetings',
    name: 'Interview debrief',
    body: `## Candidate and role
{cursor}

## Signals
- Technical:
- Problem solving:
- Communication:
- Collaboration:

## Concerns
-

## Recommendation
Hire / No hire — `,
  },
  // ---- Engineering ----
  {
    id: 'tech-spec',
    group: 'Engineering',
    name: 'Tech spec / RFC',
    body: `## Summary
{cursor}

## Problem
-

## Goals
-

## Non-goals
-

## Proposal
-

## Alternatives considered
-

## Risks and open questions
-

## Rollout plan
- [ ] `,
  },
  {
    id: 'adr',
    group: 'Engineering',
    name: 'Architecture decision (ADR)',
    body: `## Status
Proposed — {date}

## Context
{cursor}

## Decision
-

## Options considered
1.

## Consequences
- Good:
- Bad: `,
  },
  {
    id: 'postmortem',
    group: 'Engineering',
    name: 'Incident postmortem',
    body: `## Summary
{cursor}

## Impact
- Who was affected:
- Duration:
- Severity:

## Timeline
-

## Root cause
-

## What went well
-

## What went badly
-

## Action items
- [ ] `,
  },
  {
    id: 'bug',
    group: 'Engineering',
    name: 'Bug report',
    body: `## What happened
{cursor}

## Steps to reproduce
1.

## Expected
-

## Actual
-

## Environment
- Version:
- Browser / OS: `,
  },
  {
    id: 'release',
    group: 'Engineering',
    name: 'Release checklist',
    body: `## Release
{cursor}

## Before
- [ ] Changelog written
- [ ] Migrations reviewed
- [ ] Feature flags set
- [ ] Rollback plan agreed

## After
- [ ] Smoke test in production
- [ ] Error rates and dashboards checked
- [ ] Announced`,
  },
  {
    id: 'oncall-handover',
    group: 'Engineering',
    name: 'On-call handover',
    body: `## Week of {date}
{cursor}

## Incidents
-

## Ongoing issues to watch
-

## Noisy alerts to fix
- [ ]

## Notes for next on-call
- `,
  },
];

// ---- Your own templates (templates/*.md in the Jot folder) ----

const HIDDEN_FILE = 'templates/_hidden.md';
/** The templates/ files last read (or since written). */
let ownFiles: Files = new Map();
const listeners = new Set<() => void>();
let snapshot: Template[] = BUILT_IN.map((t) => ({ ...t, builtIn: true }));
let hidden: string[] = [];

function rebuild() {
  const own: Template[] = [];
  const edits = new Map<string, Template>();
  hidden = [];
  for (const [path, text] of ownFiles) {
    const m = /^templates\/([^/]+)\.md$/i.exec(path);
    if (!m) continue;
    const fm = readFrontMatter(text, ['name', 'group', 'replaces', 'hidden']);
    if (path === HIDDEN_FILE) {
      const h = fm.fields.hidden;
      hidden = Array.isArray(h) ? h.map(String) : typeof h === 'string' && h ? [h] : [];
      continue;
    }
    if (m[1].startsWith('_')) continue;
    const replaces = typeof fm.fields.replaces === 'string' ? fm.fields.replaces : '';
    const base = BUILT_IN.find((t) => t.id === replaces);
    const t: Template = { id: base ? base.id : `own:${m[1]}`, name: String(fm.fields.name || m[1]), group: String(fm.fields.group || base?.group || 'Yours'), body: fm.body.replace(/\s+$/, ''), own: true, builtIn: !!base, file: path };
    if (base) edits.set(base.id, t);
    else own.push(t);
  }
  own.sort((a, b) => a.name.localeCompare(b.name));
  const next = [...own, ...BUILT_IN.filter((t) => !hidden.includes(t.id)).map((t) => edits.get(t.id) ?? { ...t, builtIn: true })];
  if (JSON.stringify(next) === JSON.stringify(snapshot)) return;
  snapshot = next;
  listeners.forEach((f) => f());
}

/** Reads templates/*.md out of the folder's files. Called whenever the folder is read. */
export function loadOwnTemplates(files: Files) {
  ownFiles = new Map([...files].filter(([p]) => /^templates\/[^/]+\.md$/i.test(p)));
  rebuild();
}

export const allTemplates = () => snapshot;
export function useTemplates() {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => snapshot,
  );
}
export const templateById = (id: string | undefined) => (id ? snapshot.find((t) => t.id === id) : undefined);
/** The built-in templates you've deleted. */
export const hiddenBuiltIns = () => BUILT_IN.filter((t) => hidden.includes(t.id));
/** Has this built-in template been changed from how Jot has it? */
export const isEdited = (t: Template) => !!t.builtIn && !!t.own;
export const originalOf = (id: string) => BUILT_IN.find((t) => t.id === id);

/** Groups in menu order: yours first, then 1:1s, Meetings, Engineering. */
export function groupTemplates(list: Template[]) {
  const groups = new Map<string, Template[]>();
  for (const t of list) groups.set(t.group, [...(groups.get(t.group) ?? []), t]);
  return [...groups];
}

/** Can your own templates be saved? Only with a folder behind the app. */
export const canSaveTemplates = !!folder;

const fileName = (name: string) => name.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, '-').trim().slice(0, 80) || 'Template';
const fileText = (body: string, fields: [string, string | undefined][]) => {
  const lines = fields.filter(([, v]) => v).map(([k, v]) => `${k}: ${/^[\w ./-]+$/.test(v!) ? v : JSON.stringify(v)}`);
  return `${lines.length ? `---\n${lines.join('\n')}\n---\n` : ''}${body.replace(/\s+$/, '')}\n`;
};
/** Writes (or with null, removes) files in templates/, and shows the change straight away. */
async function write(changes: [string, string | null][]) {
  if (!folder) return;
  await folder.write(changes);
  for (const [p, t] of changes) t === null ? ownFiles.delete(p) : ownFiles.set(p, t);
  rebuild();
}
/** A file name not taken by another template (case aside, as the Mac's disk ignores it). */
function freeName(name: string, except?: string) {
  const taken = (n: string) => [...ownFiles.keys()].some((p) => p !== except && p.toLowerCase() === `templates/${n}.md`.toLowerCase());
  let n = fileName(name);
  for (let i = 2; taken(n); i++) n = `${fileName(name)} ${i}`;
  return n;
}

/** Saves text as templates/<name>.md and makes it available straight away. */
export async function saveTemplate(name: string, body: string) {
  const n = freeName(name);
  await write([[`templates/${n}.md`, fileText(body, [])]]);
  return `own:${n}`;
}

/** A new, empty template of your own. Gives back its id. */
export async function createTemplate(group = 'Yours') {
  const n = freeName('New template');
  await write([[`templates/${n}.md`, fileText('', [['group', group === 'Yours' ? undefined : group]])]]);
  return `own:${n}`;
}

/**
 * Changes a template's name, group or text. A built-in becomes your edit of it (keeping its id);
 * one of yours that's renamed moves to a new file and a new id. Gives back its id after.
 */
export async function updateTemplate(t: Template, patch: { name?: string; group?: string; body?: string }) {
  const name = patch.name?.trim() || t.name;
  const group = patch.group?.trim() || t.group;
  const body = patch.body ?? t.body;
  const base = t.builtIn ? originalOf(t.id) : undefined;
  const n = name === t.name && t.file ? /^templates\/(.+)\.md$/.exec(t.file)![1] : freeName(name, t.file);
  const path = `templates/${n}.md`;
  // A name a file can't have ("1:1 check-in") is kept in the file.
  const text = fileText(body, [['name', n === name ? undefined : name], ['replaces', base?.id], ['group', group === (base?.group ?? 'Yours') ? undefined : group]]);
  await write([...(t.file && t.file !== path ? ([[t.file, null]] as [string, null][]) : []), [path, text]]);
  return base ? base.id : `own:${n}`;
}

/** Back to how Jot has it: drops your edit of a built-in. */
export async function resetTemplate(t: Template) {
  if (t.builtIn && t.file) await write([[t.file, null]]);
}

/** Deletes a template: your file goes; a built-in is hidden. Gives back how to undo it. */
export async function deleteTemplate(t: Template): Promise<() => Promise<void>> {
  const file = t.file;
  const before = file ? ownFiles.get(file) : undefined;
  const hiddenBefore = ownFiles.get(HIDDEN_FILE) ?? null;
  const changes: [string, string | null][] = [];
  if (file) changes.push([file, null]);
  if (t.builtIn) changes.push([HIDDEN_FILE, `---\nhidden: [${[...hidden, t.id].join(', ')}]\n---\nBuilt-in templates deleted in Jot. Remove a name to bring it back.\n`]);
  await write(changes);
  return () => write([...(file && before ? ([[file, before]] as [string, string][]) : []), ...(t.builtIn ? ([[HIDDEN_FILE, hiddenBefore]] as [string, string | null][]) : [])]);
}

/** Brings back the built-in templates you deleted. */
export const restoreBuiltIns = () => write([[HIDDEN_FILE, null]]);

// ---- Filling one in ----

const longDate = () => new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** The template's text with {date} filled in, and where {cursor} was (-1 if nowhere). */
export function fillTemplate(t: Template): { text: string; cursor: number } {
  const text = t.body.replace(/\{date\}/g, longDate());
  const at = text.indexOf('{cursor}');
  return at < 0 ? { text, cursor: -1 } : { text: text.replace('{cursor}', ''), cursor: at };
}

/** The text an entry starts with from this template (to tell an untouched entry from one you wrote in). */
export const templateText = (id: string | undefined) => {
  const t = templateById(id);
  return t ? fillTemplate(t).text : '';
};

/**
 * Puts a template in the editor: in place of an empty line (or an empty editor), else on new lines
 * after the current one. The cursor goes where the template says.
 */
export function insertTemplate(view: EditorView, t: Template, replaceFrom?: number, replaceTo?: number) {
  const { text, cursor } = fillTemplate(t);
  const { state } = view;
  let from: number;
  let to: number;
  let insert = text;
  if (replaceFrom !== undefined && replaceTo !== undefined) {
    from = replaceFrom;
    to = replaceTo;
  } else {
    const line = state.doc.lineAt(state.selection.main.head);
    if (!line.text.trim()) {
      from = line.from;
      to = line.to;
    } else {
      from = to = line.to;
      insert = `\n\n${text}`;
    }
  }
  const offset = insert.length - text.length;
  const caret = from + offset + (cursor >= 0 ? cursor : text.length);
  view.dispatch({ changes: { from, to, insert }, selection: { anchor: caret }, scrollIntoView: true, userEvent: 'input.template' });
  view.focus();
}
