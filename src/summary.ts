/**
 * A note or a meeting entry written up to paste elsewhere: its title and date, who was there, what was
 * written, and the actions that came out of it. As markdown, or in Slack's flavour (*bold*, • bullets).
 */
import { IMAGE_MD } from './NoteImage';
import { dayLabel, MENTION_RE, noteTag, personFor, plainTitle, todoTags, type Data, type Entry, type Note, type Todo } from './store';

export type SummaryStyle = 'markdown' | 'slack';

const names = (d: Data, handles: string[] | undefined) => (handles ?? []).map((h) => personFor(d.people, h)?.name ?? h);
const list = (xs: string[]) => (xs.length <= 2 ? xs.join(' and ') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

/** @handles as people's names. */
const withNames = (d: Data, text: string) => text.replace(MENTION_RE, (_m, pre: string, h: string) => `${pre}${personFor(d.people, h)?.name ?? `@${h}`}`);

/** A note's text, tidied for pasting: no pictures, names for @handles, and Slack's formatting if asked. */
function body(d: Data, text: string, style: SummaryStyle) {
  let lines = withNames(d, text.replace(IMAGE_MD, ''))
    .split('\n')
    .map((l) => l.replace(/\s+$/, ''))
    // Empty list items left over from a template.
    .filter((l) => !/^\s*(?:[-*+]|\d+\.)(?:\s+\[[ xX]\])?\s*$/.test(l));
  if (style === 'markdown') {
    // The summary's own title is "##", so the text's headings go one level under it.
    lines = lines.map((l) => (/^#{1,5}\s/.test(l) ? `#${l}` : l));
  } else {
    lines = lines.map((l) =>
      l
        .replace(/^#{1,6}\s+(.*)$/, '*$1*')
        .replace(/^(\s*)[-*+]\s+\[[xX]\]\s+/, '$1☑ ')
        .replace(/^(\s*)[-*+]\s+\[ \]\s+/, '$1☐ ')
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/\*\*([^*]+)\*\*/g, '*$1*')
        .replace(/~~([^~]+)~~/g, '~$1~')
        .replace(/==([^=]+)==/g, '$1')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)'),
    );
  }
  // No runs of blank lines.
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function actionLine(d: Data, t: Todo, style: SummaryStyle) {
  const title = withNames(d, plainTitle(t.title));
  const due = t.due ? ` (due ${dayLabel(t.due).toLowerCase() === 'today' ? 'today' : dayLabel(t.due)})` : '';
  return `${style === 'slack' ? '☐' : '- [ ]'} ${title}${due}`;
}

function assemble(d: Data, style: SummaryStyle, title: string, who: string[], text: string, actions: Todo[]) {
  const out = [style === 'slack' ? `*${title}*` : `## ${title}`];
  if (who.length) out.push(`With ${list(who)}`);
  const written = body(d, text, style);
  if (written) out.push('', written);
  if (actions.length) out.push('', style === 'slack' ? '*Actions*' : '### Actions', ...actions.map((t) => actionLine(d, t, style)));
  return out.join('\n');
}

const openActions = (d: Data, note: Note) => {
  const tag = noteTag(note);
  return tag ? d.todos.filter((t) => !t.done && todoTags(t).includes(tag)) : [];
};
const dayOf = (t: number) => {
  const x = new Date(t);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
};

/** One meeting: its date, who came, what was written, and the open actions added from that day until the next meeting. */
export function entrySummary(d: Data, note: Note, entry: Entry, style: SummaryStyle) {
  const later = (note.entries ?? []).filter((e) => e.date > entry.date).map((e) => e.date).sort()[0];
  const actions = openActions(d, note).filter((t) => dayOf(t.createdAt) >= entry.date && (!later || dayOf(t.createdAt) < later));
  const date = new Date(`${entry.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  return assemble(d, style, `${note.title.trim() || 'Meeting'} — ${date}`, names(d, entry.people), entry.body, actions);
}

/** A one-time note, with all its open actions. */
export function noteSummary(d: Data, note: Note, style: SummaryStyle) {
  return assemble(d, style, note.title.trim() || 'Note', names(d, note.people), note.body.replace(/(^|\n)#[\p{L}\d/_-]+\s*$/u, ''), openActions(d, note));
}

/** Puts text on the clipboard. */
export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Older WebKit without clipboard access: a hidden field and the copy command.
    const area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  }
}
