/**
 * A meeting's actions are written in its notes: a checklist line in an entry ("- [ ] Priya to send the quote")
 * is a to-do, tagged with the meeting. The line carries the to-do's id in a comment right after its box,
 *
 *   - [ ] <!-- todo:ab12cd34 --> Priya to send the quote
 *
 * hidden in the editor. `syncActions` keeps the two in step after every change: edit or tick the line and the
 * to-do follows; edit, tick or delete the to-do (in To-Dos, Today…) and the line follows.
 */
import { noteTag, uid, type Data, type Entry, type Note, type Todo } from './store';

/** A checklist line, and its to-do's id if it has one yet: [, indent+bullet, box char, id, text]. */
const LINE = /^(\s*[-*+] )\[([ xX])\] (?:<!-- todo:([\w-]+) --> ?)?(.*)$/;
/** Just the marker, wherever it is. */
export const MARKER = /<!-- todo:[\w-]+ --> ?/g;

/** Text without the hidden to-do markers: for previews, search and summaries. */
export const withoutMarkers = (s: string) => s.replace(MARKER, '');

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The to-do's title as the line shows it: without the meeting's own #tag. */
const lineText = (title: string, tag: string) =>
  title
    .replace(new RegExp(`(^|\\s)#${escape(tag)}(?=\\s|$)`, 'i'), '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();
/** The line's text as a to-do's title: with the meeting's #tag, so it shows among the meeting's actions. */
const titleOf = (text: string, tag: string) => (lineText(text, tag) === text.trim() ? `${text.trim()} #${tag}` : text.trim());

const isMeeting = (n: Note) => !!n.entries;

/** The action line being typed right now: it becomes a to-do once you leave it, not on its first letter. */
let typing: string | null = null;
export const setTyping = (line: string | null) => {
  typing = line;
};

/** Links an entry's new action lines now (the cursor has left the one being typed). */
export function relink(d: Data, entryId: string): Data {
  const blank = { ...d, notes: d.notes.map((n) => (n.entries?.some((e) => e.id === entryId) ? { ...n, entries: n.entries.map((e) => (e.id === entryId ? { ...e, body: '' } : e)) } : n)) };
  return syncActions(blank, d);
}

/** The ids of the to-dos written in a meeting's notes, and which entry each is in. */
export function actionsIn(n: Note): Map<string, Entry> {
  const out = new Map<string, Entry>();
  for (const e of n.entries ?? [])
    for (const l of e.body.split('\n')) {
      const m = LINE.exec(l);
      if (m?.[3]) out.set(m[3], e);
    }
  return out;
}

/**
 * Brings meeting notes and to-dos back in step after a change (`prev` → `next`). Where an entry was edited, its
 * lines win; where it wasn't, the to-dos win. Returns `next` itself when nothing needed doing.
 */
export function syncActions(prev: Data, next: Data): Data {
  if (prev.notes === next.notes && prev.todos === next.todos) return next;
  const todos = new Map(next.todos.map((t) => [t.id, t]));
  const hadTodo = new Set(prev.todos.map((t) => t.id));
  const prevNotes = new Map(prev.notes.map((n) => [n.id, n]));
  const seen = new Set<string>();
  let todosChanged = false;
  let notesChanged = false;
  const now = Date.now();
  const removed: string[] = [];

  const notes = next.notes.map((n) => {
    if (!isMeeting(n)) return n;
    const tag = noteTag(n);
    if (!tag) return n;
    const before = prevNotes.get(n.id);
    const prevEntries = new Map((before?.entries ?? []).map((e) => [e.id, e]));
    let entriesChanged = false;

    const entries = n.entries!.map((e) => {
      const old = prevEntries.get(e.id);
      const edited = !old || old.body !== e.body;
      const lines = e.body.split('\n');
      let bodyChanged = false;
      const kept: string[] = [];
      for (const l of lines) {
        const m = LINE.exec(l);
        if (!m) {
          kept.push(l);
          continue;
        }
        const [, lead, box, idIn, rawText] = m;
        const text = rawText.trim();
        const done = box !== ' ';
        // A line pasted twice: the copy is a new action.
        const id = idIn && !seen.has(idIn) ? idIn : undefined;
        if (!id && !text) {
          // An empty checklist line: nothing to link yet (and a copied marker is dropped).
          if (idIn) bodyChanged = true;
          kept.push(idIn ? `${lead}[${box}] ` : l);
          continue;
        }
        if (!id) {
          // Not yet: not touched, or still being typed.
          if (!edited || l === typing) {
            kept.push(l);
            continue;
          }
          const t: Todo = { id: uid(), title: titleOf(text, tag), done, createdAt: now, ...(done ? { doneAt: now } : {}) };
          todos.set(t.id, t);
          seen.add(t.id);
          todosChanged = bodyChanged = true;
          kept.push(`${lead}[${box}] <!-- todo:${t.id} --> ${text}`);
          continue;
        }
        seen.add(id);
        const todo = todos.get(id);
        if (edited) {
          // The line wins. Emptied: the action goes.
          if (!text) {
            if (todo) {
              todos.delete(id);
              todosChanged = true;
            }
            kept.push(`${lead}[${box}] `);
            bodyChanged = true;
            continue;
          }
          const sameText = todo && lineText(todo.title, tag) === lineText(text, tag);
          if (!todo || !sameText || todo.done !== done) {
            const base: Todo = todo ?? { id, title: '', done: false, createdAt: now };
            const t: Todo = { ...base, title: sameText ? base.title : titleOf(text, tag), done };
            if (done && !base.done) {
              t.doneAt = now;
              delete t.startedAt;
            }
            if (!done) delete t.doneAt;
            todos.set(id, t);
            todosChanged = true;
          }
          kept.push(l);
          continue;
        }
        // The to-do wins.
        if (!todo) {
          if (hadTodo.has(id)) {
            // Deleted elsewhere: so is its line.
            bodyChanged = true;
            continue;
          }
          // Never existed (a file edited by hand): make it.
          todos.set(id, { id, title: titleOf(text, tag), done, createdAt: now, ...(done ? { doneAt: now } : {}) });
          todosChanged = true;
          kept.push(l);
          continue;
        }
        const want = `${lead}[${todo.done ? 'x' : ' '}] <!-- todo:${id} --> ${lineText(todo.title, tag)}`;
        if (want !== l && (lineText(todo.title, tag) !== lineText(text, tag) || todo.done !== done)) {
          kept.push(want);
          bodyChanged = true;
        } else kept.push(l);
      }
      // A line taken out of an entry that's still here: its to-do goes too, unless the line just moved
      // (checked once every note is done). ⌘Z in the notes brings both back.
      if (old && edited)
        for (const l of old.body.split('\n')) {
          const id = LINE.exec(l)?.[3];
          if (id) removed.push(id);
        }
      if (!bodyChanged) return e;
      entriesChanged = true;
      return { ...e, body: kept.join('\n') };
    });
    if (!entriesChanged) return n;
    notesChanged = true;
    return { ...n, entries };
  });

  for (const id of removed)
    if (!seen.has(id) && todos.has(id)) {
      todos.delete(id);
      todosChanged = true;
    }
  if (!todosChanged && !notesChanged) return next;
  // Keep the to-dos in their order, new ones at the end.
  const order = next.todos.map((t) => t.id).filter((id) => todos.has(id));
  const added = [...todos.keys()].filter((id) => !next.todos.some((t) => t.id === id));
  return {
    ...next,
    ...(notesChanged ? { notes } : {}),
    ...(todosChanged ? { todos: [...order, ...added].map((id) => todos.get(id)!) } : {}),
  };
}
