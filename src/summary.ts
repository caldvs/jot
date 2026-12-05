/**
 * A note or a meeting entry written up to paste elsewhere: its title and date, who was there, what was
 * written, and the actions that came out of it. Copied for Teams: formatted (HTML), with plain text for anywhere else.
 */
import { actionsIn, withoutMarkers } from './actions';
import { splitActions, splitOutcome } from './outcome';
import { IMAGE_MD } from './NoteImage';
import { dayKey, dayLabel, MENTION_RE, noteTag, personFor, plainTitle, todoTags, type Data, type Entry, type Note, type Scratch, type Todo } from './store';

export type SummaryStyle = 'markdown' | 'plain';


/** @handles as people's names. */
const withNames = (d: Data, text: string) => text.replace(MENTION_RE, (_m, pre: string, h: string) => `${pre}${personFor(d.people, h)?.name ?? `@${h}`}`);

/** A note's text, tidied for pasting: no pictures, names for @handles, and no markdown in plain text. */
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
        .replace(/^#{1,6}\s+(.*)$/, '$1')
        .replace(/^(\s*)[-*+]\s+\[[xX]\]\s+/, '$1☑ ')
        .replace(/^(\s*)[-*+]\s+\[ \]\s+/, '$1☐ ')
        .replace(/^(\s*)[-*+]\s+/, '$1• ')
        .replace(/\*\*([^*]+)\*\*/g, '$1')
        .replace(/~~([^~]+)~~/g, '$1')
        .replace(/==([^=]+)==/g, '$1')
        .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1 ($2)'),
    );
  }
  // No runs of blank lines.
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

function actionLine(d: Data, t: Todo, style: SummaryStyle) {
  const title = withNames(d, plainTitle(t.title));
  const due = t.due ? ` (due ${dayLabel(t.due).toLowerCase() === 'today' ? 'today' : dayLabel(t.due)}${t.dueTime ? ` ${t.dueTime}` : ''})` : '';
  return `${style === 'plain' ? '☐' : '- [ ]'} ${title}${due}`;
}

/** "With Priya Nair, Tom Hughes": who was there, by name. */
const withLine = (d: Data, handles: string[] | undefined) => (handles?.length ? `With ${handles.map((h) => personFor(d.people, h)?.name ?? `@${h}`).join(', ')}` : '');

/** The scratch pads saved into a meeting entry or note (`owner` is its id), oldest first. */
const scratchesFor = (d: Data, owner: string) => (d.scratches ?? []).filter((s) => s.for === owner && s.text.trim()).sort((a, b) => a.createdAt - b.createdAt);
const clock = (t: number) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** The meeting's notes, then its scratch pads, then what came of it (its outcome), then the open actions. */
function assemble(d: Data, style: SummaryStyle, title: string, text: string, actions: Todo[], people?: string[], scratches: Scratch[] = []) {
  const out = [style === 'plain' ? title : `## ${title}`];
  const who = withLine(d, people);
  if (who) out.push(style === 'plain' ? who : `*${who}*`);
  const { main, outcome } = splitOutcome(text);
  // The entry's own Actions section is left out: its actions are listed at the end, from To-Dos, as they are now.
  const written = body(d, splitActions(main).notes, style);
  if (written) out.push('', written);
  for (const s of scratches) {
    const head = `Scratch pad · ${clock(s.createdAt)}`;
    out.push('', style === 'plain' ? head : `### ${head}`, body(d, s.text, style));
  }
  if (outcome) out.push('', style === 'plain' ? 'Outcome' : '### Outcome', body(d, outcome, style));
  if (actions.length) out.push('', style === 'plain' ? 'Actions' : '### Actions', ...actions.map((t) => actionLine(d, t, style)));
  return out.join('\n');
}

const openActions = (d: Data, note: Note) => {
  const tag = noteTag(note);
  return tag ? d.todos.filter((t) => !t.done && todoTags(t).includes(tag)) : [];
};

/** Who a meeting's summary is about: its people, or a 1:1's one person. */
const entryPeople = (note: Note, entry: Entry) => (entry.people?.length ? entry.people : (note.people?.length ?? 0) === 1 ? note.people : undefined);

/** One meeting: its date, what was written, and the open actions added from that day until the next meeting. */
export function entrySummary(d: Data, note: Note, entry: Entry, style: SummaryStyle) {
  const later = (note.entries ?? []).filter((e) => e.date > entry.date).map((e) => e.date).sort()[0];
  // Actions written in this entry already show in its text.
  const written = new Set([...actionsIn({ ...note, entries: [entry] }).keys()]);
  const actions = openActions(d, note).filter((t) => !written.has(t.id) && dayKey(new Date(t.createdAt)) >= entry.date && (!later || dayKey(new Date(t.createdAt)) < later));
  const date = new Date(`${entry.date}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  // A 1:1's entries don't ask who was there: it's the note's one person.
  return assemble(d, style, `${note.title.trim() || 'Meeting'} — ${date}`, withoutMarkers(entry.body), actions, entryPeople(note, entry), scratchesFor(d, entry.id));
}

/** A one-time note, with all its open actions. */
export function noteSummary(d: Data, note: Note, style: SummaryStyle) {
  return assemble(d, style, note.title.trim() || 'Note', note.body.replace(/(^|\n)#[\p{L}\d/_-]+\s*$/u, ''), openActions(d, note), note.people, scratchesFor(d, note.id));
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

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** Bold, italic, struck, highlighted and linked text, as HTML. */
const inline = (s: string) =>
  esc(s)
    .replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>')
    .replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<i>$2</i>')
    .replace(/~~([^~]+)~~/g, '<s>$1</s>')
    .replace(/==([^=]+)==/g, '<mark>$1</mark>');

const SPACER = '<p><br></p>';

/** A summary's markdown as HTML that Teams (and Outlook, Word…) keeps the formatting of when pasted. */
export function summaryHtml(md: string) {
  const out: string[] = [];
  const lines = md.split('\n');
  let list: 'ul' | 'ol' | null = null;
  const endList = () => {
    if (list) out.push(`</${list}>`);
    list = null;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    const task = /^\s*[-*+]\s+\[([ xX])\]\s+(.*)$/.exec(l);
    const bullet = /^\s*[-*+]\s+(.*)$/.exec(l);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(l);
    if (/^\s*\|.*\|\s*$/.test(l)) {
      endList();
      const rows: string[][] = [];
      for (; i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i]); i++)
        if (!/^\s*\|(\s*:?-+:?\s*\|)+\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map((c) => c.trim()));
      i--;
      const cell = (tag: string, c: string) => `<${tag} style="border:1px solid #d0d0d0;padding:4px 8px;text-align:left">${inline(c)}</${tag}>`;
      out.push(`<table style="border-collapse:collapse">${rows.map((r, n) => `<tr>${r.map((c) => cell(n ? 'td' : 'th', c)).join('')}</tr>`).join('')}</table>`);
    } else if (h) {
      endList();
      // The summary's own title, then the note's headings.
      out.push(h[1].length <= 2 ? `<h3>${inline(h[2])}</h3>` : `<p><b>${inline(h[2])}</b></p>`);
    } else if (task) {
      // A to-do is its box and its words, not a bullet with a box in it.
      endList();
      out.push(`<p>${task[1] === ' ' ? '☐' : '☑'} ${inline(task[2])}</p>`);
    } else if (bullet) {
      if (list !== 'ul') (endList(), out.push('<ul>'), (list = 'ul'));
      out.push(`<li>${inline(bullet[1])}</li>`);
    } else if (num) {
      if (list !== 'ol') (endList(), out.push('<ol>'), (list = 'ol'));
      out.push(`<li>${inline(num[1])}</li>`);
    } else if (!l.trim()) {
      // Teams drops the space between paragraphs, so a blank line in the note becomes an empty line there.
      endList();
      if (out.length && out[out.length - 1] !== SPACER) out.push(SPACER);
    }
    else (endList(), out.push(`<p>${inline(l)}</p>`));
  }
  endList();
  return out.join('');
}

/** Puts a summary on the clipboard for Teams: formatted, with plain text for apps that don't take formatting. */
export async function copyForTeams(md: string, plain: string) {
  try {
    await navigator.clipboard.write([
      new ClipboardItem({
        'text/html': new Blob([summaryHtml(md)], { type: 'text/html' }),
        'text/plain': new Blob([plain], { type: 'text/plain' }),
      }),
    ]);
    return true;
  } catch {
    return copyText(plain);
  }
}
