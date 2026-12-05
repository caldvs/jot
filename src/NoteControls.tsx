/** Buttons and hooks the note editors share: Copy for Teams, a note's menu, adding a person. */
import { useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { TodosView } from './TodosView';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { addPerson, noteTag, tagStyle, todayKey, todoTags, type Data, type Note } from './store';
import { copyForTeams, type SummaryStyle } from './summary';
import { isRecurring } from './noteHelpers';

/** A copy button: the note or meeting written up for Teams (formatted when pasted there). */
/** `label`: a word button ("Copy") instead of the icon, as a note in Notes has. */
export function CopyMenu({ make, small, label }: { make: (style: SummaryStyle) => string; small?: boolean; label?: boolean }) {
  const notice = useOfferUndo();
  const copy = async () => {
    const ok = await copyForTeams(make('markdown'), make('plain'));
    notice(ok ? 'Copied for Teams' : 'Couldn’t copy');
  };
  return (
    <span className="copy-menu">
      {label ? (
        <button type="button" className="text-btn" title="Copy for Teams" onClick={copy}>
          Copy
        </button>
      ) : (
        <button type="button" className={small ? 'icon-btn sm' : 'icon-btn'} title="Copy for Teams" onClick={copy}>
          <Icon.Copy width={small ? 14 : 17} height={small ? 14 : 17} />
        </button>
      )}
    </span>
  );
}

/** To-dos added inside a note. Each gets the note's title as a #tag, so To-Dos groups them under it. */
export function NoteActions({ note, data, setData }: { note: Note; data: Data; setData: Dispatch<SetStateAction<Data>> }) {
  const meeting = isRecurring(note);
  const tag = noteTag(note);
  const open = tag ? data.todos.filter((t) => !t.done && todoTags(t).includes(tag)) : [];
  // The meeting's to-dos when you opened it. One you add while you're here stays in its entry for now, so the list
  // doesn't jump as you write; it joins Still open next time you come to the meeting. (To-Dos has it straight away.)
  const known = useMemo(() => new Set(tag ? data.todos.filter((t) => todoTags(t).includes(tag)).map((t) => t.id) : []), [note.id]); // eslint-disable-line react-hooks/exhaustive-deps
  if (meeting && tag) {
    // A meeting's actions are written in its notes. Up here: the ones left open in earlier entries, to go through at
    // the start. The newest entry's own actions are already right there in it, so they aren't repeated.
    const entries = note.entries ?? [];
    const ids = (body: string) => [...body.matchAll(/<!-- todo:([\w-]+) -->/g)].map((m) => m[1]);
    const today = todayKey();
    const newest = entries.find((e) => e.date <= today)?.date ?? entries[0]?.date ?? '';
    const own = new Set(entries.filter((e) => e.date >= newest).flatMap((e) => ids(e.body)));
    const from: Record<string, string> = {};
    for (const e of entries) {
      const d = new Date(`${e.date}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
      for (const id of ids(e.body)) from[id] ??= d;
    }
    const hide = open.filter((t) => !known.has(t.id) || own.has(t.id)).map((t) => t.id);
    const still = open.length - hide.length;
    if (!still) return null;
    return (
      <section className="note-actions still-open">
        <h3 className="note-actions-head">
          From earlier
          <span className="note-actions-count">{still}</span>
        </h3>
        <TodosView key={tag} scope={{ kind: 'note', tag, except: hide, noAdd: true, from }} data={data} setData={setData} embedded />
      </section>
    );
  }
  return (
    <section className="note-actions">
      <h3 className="note-actions-head">
        Actions
        {open.length > 0 && <span className="note-actions-count">{open.length} open</span>}
        <span className="grow" />
        {tag && (
          <span className="tag" style={tagStyle(tag)}>
            #{tag}
          </span>
        )}
      </h3>
      {tag ? (
        <TodosView key={tag} scope={{ kind: 'note', tag }} data={data} setData={setData} embedded />
      ) : (
        <p className="note-actions-hint">Give the note a title to add actions. They’ll be tagged with it.</p>
      )}
    </section>
  );
}

/** For the editor's @ suggestions: adds a name to People and gives back their handle. */
export function useAddPerson(data: Data, setData: Dispatch<SetStateAction<Data>>) {
  const latest = useRef(data);
  latest.current = data;
  return (name: string) => {
    const { data: next, person } = addPerson(latest.current, name);
    latest.current = next;
    setData(next);
    return person.handle;
  };
}
