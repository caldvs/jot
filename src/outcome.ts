/**
 * A meeting's outcome: what came of it, in a line or two. In the file it's an "Outcome" heading at the end of the
 * entry, so it stays plain markdown; on screen it's its own line under the notes, and What I Did shows it under the
 * meeting. A meeting's actions are the same kind of thing: an "Actions" heading of checklist lines, kept just before the
 * outcome, shown as their own field beside it.
 */
const HEAD = /^#{1,6}\s+outcomes?\s*:?\s*$/i;

/** The entry's notes and its outcome, apart. Only a last "Outcome" section counts (one with no heading after it). */
export function splitOutcome(body: string): { main: string; outcome: string } {
  const lines = body.split('\n');
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (HEAD.test(lines[i].trim())) {
      at = i;
      break;
    }
    if (/^\s*#{1,6}\s/.test(lines[i])) break;
  }
  if (at < 0) return { main: body, outcome: '' };
  // The notes as typed, less the one blank line before the heading: a trailing space ("- " just started) or empty
  // line has to come back as it went in, or the editor would lose it as you type.
  return { main: lines.slice(0, at).join('\n').replace(/\n$/, ''), outcome: lines.slice(at + 1).join('\n').trim() };
}

/** Back into one body: the notes, then the outcome under its heading (left out when there's none). */
export function joinOutcome(main: string, outcome: string) {
  const o = outcome.trim();
  if (!o) return main;
  return `${main ? `${main}\n\n` : ''}## Outcome\n${o}`;
}

const ACTIONS = /^#{1,6}\s+actions?\s*:?\s*$/i;

/**
 * The entry's notes and its Actions section, apart (`body` is the entry without its outcome). Only a last "Actions"
 * section counts (one with no heading after it). Checklist lines written in the notes themselves stay there.
 */
export function splitActions(body: string): { notes: string; actions: string } {
  const lines = body.split('\n');
  let at = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (ACTIONS.test(lines[i].trim())) {
      at = i;
      break;
    }
    if (/^\s*#{1,6}\s/.test(lines[i])) break;
  }
  if (at < 0) return { notes: body, actions: '' };
  // Both as typed, like splitOutcome: a just-started "- [ ] " has to come back with its space.
  return { notes: lines.slice(0, at).join('\n').replace(/\n$/, ''), actions: lines.slice(at + 1).join('\n') };
}

/** Back into one: the notes, then the actions under their heading (left out when there are none). */
export function joinActions(notes: string, actions: string) {
  if (!actions.trim()) return notes;
  return `${notes ? `${notes}\n\n` : ''}## Actions\n${actions}`;
}
