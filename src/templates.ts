/**
 * Templates: ready-made outlines for a note or a meeting entry (a 1:1, a retro, an incident write-up…).
 * Insert one from the bar at the top of a note, by typing / at the start of a line, or from ⌘K.
 * A recurring note can also start each new entry from one (Note.template).
 *
 * Your own templates are markdown files in the Jot folder's templates/ folder: the file name is the
 * template's name, and an optional `group: …` line in front matter files it under a heading.
 * In a template, {date} becomes the date ("Tuesday 24 November") and {cursor} is where typing starts.
 */
import { useSyncExternalStore } from 'react';
import type { EditorView } from '@codemirror/view';
import { readFrontMatter, type Files } from './format';
import { folder } from './folder';

export type Template = { id: string; name: string; group: string; body: string; own?: boolean };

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

let own: Template[] = [];
/** The templates/ files last read, so a newly saved one can join them. */
let ownFiles: Files = new Map();
const listeners = new Set<() => void>();
let snapshot: Template[] = BUILT_IN;

/** Reads templates/*.md out of the folder's files. Called whenever the folder is read. */
export function loadOwnTemplates(files: Files) {
  const next: Template[] = [];
  ownFiles = new Map([...files].filter(([p]) => /^templates\/[^/]+\.md$/i.test(p)));
  for (const [path, text] of ownFiles) {
    const m = /^templates\/([^/]+)\.md$/i.exec(path)!;
    const fm = readFrontMatter(text, ['group']);
    next.push({ id: `own:${m[1]}`, name: m[1], group: String(fm.fields.group || 'Yours'), body: fm.body.replace(/\s+$/, ''), own: true });
  }
  next.sort((a, b) => a.name.localeCompare(b.name));
  if (JSON.stringify(next) === JSON.stringify(own)) return;
  own = next;
  snapshot = [...own, ...BUILT_IN];
  listeners.forEach((f) => f());
}

export const allTemplates = () => snapshot;
export function useTemplates() {
  return useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => snapshot,
  );
}
export const templateById = (id: string | undefined) => (id ? snapshot.find((t) => t.id === id) : undefined);

/** Groups in menu order: yours first, then 1:1s, Meetings, Engineering. */
export function groupTemplates(list: Template[]) {
  const groups = new Map<string, Template[]>();
  for (const t of list) groups.set(t.group, [...(groups.get(t.group) ?? []), t]);
  return [...groups];
}

/** Can your own templates be saved? Only with a folder behind the app. */
export const canSaveTemplates = !!folder;

/** Saves text as templates/<name>.md and makes it available straight away. */
export async function saveTemplate(name: string, body: string) {
  if (!folder) return;
  const clean = name.replace(/[\\/:*?"<>|#^[\]\u0000-\u001f]/g, '-').trim().slice(0, 80) || 'Template';
  await folder.write([[`templates/${clean}.md`, `${body.replace(/\s+$/, '')}\n`]]);
  loadOwnTemplates(new Map([...ownFiles, [`templates/${clean}.md`, body]]));
  return `own:${clean}`;
}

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
