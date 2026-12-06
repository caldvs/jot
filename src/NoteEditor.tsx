/**
 * One note open on its own: its title, a side column with the day and who was there, and the text.
 * As a `page` (a note in one of Notes' collections) it's just the title and the text: no day, people or outcome.
 */
import { useCallback, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { MarkdownEditor, type MarkdownEditorHandle } from './MarkdownEditor';
import { ParticipantsChip } from './People';
import * as Icon from './icons';
import { ago, tagStyle, tagsOf, type Data, type Note } from './store';
import { IMAGE_MD } from './NoteImage';
import { noteSummary } from './summary';
import { joinOutcome, splitOutcome } from './outcome';
import { CopyMenu, useAddPerson } from './NoteControls';
import { OutcomeLine } from './MeetingEditor';
import { NewBoardButton, ScratchAttachments } from './ScratchAttachments';
import { ContextMenu, type MenuItem } from './ContextMenu';
import { flatTree, pathOf, TOP } from './folders';
import { NoteTools } from './NoteTools';
import { noteDir } from './fileLinks';

/** The day a note was written, in the parts a recurring note's entries show: Wed, 25, Nov (the year when it isn't this one). */
export const writtenOn = (t: number) => {
  const d = new Date(t);
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return {
    weekday: d.toLocaleDateString('en-GB', { weekday: 'short' }),
    day: d.getDate(),
    month: d.toLocaleDateString('en-GB', { month: 'short', ...(thisYear ? {} : { year: 'numeric' }) }),
    full: d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
};

export function NoteEditor({
  note,
  data,
  setData,
  autoFocus,
  onChange,
  onDelete,
  onMakeRecurring,
  onMove,
  page,
  onOpenFolder,
  actions,
}: {
  note: Note;
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  autoFocus: boolean;
  onChange: (p: Partial<Note>) => void;
  onDelete: () => void;
  onMakeRecurring?: () => void;
  /** Move it to a collection in Notes (an id), or back to Meetings (undefined). */
  onMove: (collection: string | undefined) => void;
  /** In Notes: a page, not a meeting. */
  page?: boolean;
  /** In Notes: open one of the folders on the path above the title. */
  onOpenFolder?: (id: string) => void;
  actions: ReactNode;
}) {
  const [moveAt, setMoveAt] = useState<{ x: number; y: number } | null>(null);
  const collections = data.collections ?? [];
  const moveItems: MenuItem[] = [
    { kind: 'head', label: 'Move to' },
    ...(page ? [{ label: 'Meetings', icon: <Icon.Meetings width={14} height={14} className="c-indigo" />, run: () => onMove(undefined) }] : []),
    // Notes itself, in no folder.
    ...(note.collection !== TOP ? [{ label: 'Notes (no folder)', icon: <Icon.Note width={14} height={14} className="tree-folder" />, run: () => onMove(TOP) }] : []),
    // Every folder, inner ones indented under their parents.
    ...flatTree(collections)
      .filter(({ c }) => c.id !== note.collection)
      .map(({ c, depth }) => ({
        label: `${'\u2003'.repeat(depth)}${c.name}`,
        icon: <Icon.Folder width={14} height={14} className="tree-folder" />,
        run: () => onMove(c.id),
      })),
    ...(collections.length ? [{ kind: 'sep' as const }] : []),
    { label: 'New folder…', icon: <Icon.Plus width={14} height={14} />, run: () => window.dispatchEvent(new CustomEvent('jot:new-collection', { detail: note.id })) },
  ];
  const addPersonNamed = useAddPerson(data, setData);
  const body = useRef<MarkdownEditorHandle>(null);
  const inner = useRef<HTMLDivElement>(null);
  // Steady functions, so the tools don't set themselves up again on every keystroke.
  const bodyView = useCallback(() => body.current?.view() ?? null, []);
  const innerEl = useCallback(() => inner.current, []);
  const words = `${note.title} ${note.body.replace(IMAGE_MD, '')}`.trim().split(/\s+/).filter((w) => w && !w.startsWith('#')).length;
  const tags = tagsOf(note);
  const { main, outcome } = splitOutcome(note.body);
  const people = note.people ?? [];
  const written = writtenOn(note.createdAt);

  return (
    <div ref={inner} className={autoFocus ? 'editor-inner single fresh with-tools' : 'editor-inner single with-tools'}>
      <div className="editor-bar">
        {page ? (
          // Where it lives: its folders, then its name. Pressing the folders moves it somewhere else.
          <span className="note-where">
            <button
              type="button"
              className="note-where-path"
              title="Move to another folder, or to Meetings"
              aria-haspopup="menu"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMoveAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              {note.collection === TOP && <span>Notes</span>}
              {pathOf(collections, note.collection).map((c, i) => (
                <span key={c.id} style={{ display: 'contents' }}>
                  {i > 0 && <Icon.ChevronRight width={10} height={10} />}
                  <span>{c.name}</span>
                </span>
              ))}
            </button>
            <Icon.ChevronRight width={10} height={10} />
            <span className="note-where-name">{note.title.trim() || 'New note'}</span>
          </span>
        ) : (
          <span className="editor-bar-gap" />
        )}
        <span className="editor-actions">
          {!page && (
            <span className="editor-meta" title={`Edited ${ago(note.updatedAt).toLowerCase()}`}>
              {words} {words === 1 ? 'word' : 'words'}
            </span>
          )}
          <CopyMenu label={page} make={(style) => noteSummary(data, note, style)} />
          <NewBoardButton owner={note.id} setData={setData} />
          {!page && (
            <button
              type="button"
              className="text-btn"
              title="Move to a folder in Notes"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setMoveAt({ x: r.left, y: r.bottom + 4 });
              }}
            >
              <Icon.Folder width={14} height={14} /> Move
            </button>
          )}
          {!page && onMakeRecurring && (
            <button type="button" className="text-btn" title="Turn into a recurring note: this text becomes its first entry" onClick={onMakeRecurring}>
              <Icon.Repeat width={14} height={14} /> Make recurring
            </button>
          )}
          {page ? (
            <button type="button" className="text-btn" title="Move to Trash" onClick={onDelete}>
              Delete
            </button>
          ) : (
            <button type="button" className="icon-btn" title="Delete note" onClick={onDelete}>
              <Icon.Trash />
            </button>
          )}
        </span>
      </div>
      <div className="editor-scroll">
        <input
          className="note-title"
          value={note.title}
          placeholder="Title"
          autoFocus={autoFocus}
          onChange={(e) => onChange({ title: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              body.current?.focus();
            }
          }}
        />
        {page && (
          // When it was edited and written, then its #tags as chips, if it has any.
          <div className="page-meta">
            <span title={written.full}>
              Edited {ago(note.updatedAt).toLowerCase()} · Written {written.day} {written.month}
            </span>
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}
        {!page && tags.length > 0 && (
          <div className="tags">
            {tags.map((t) => (
              <span key={t} className="tag" style={tagStyle(t)}>
                #{t}
              </span>
            ))}
          </div>
        )}
        {/* Laid out like a recurring note: Actions on a sheet, then the writing on its own sheet. */}
        {actions}
        <section className={page ? 'body-sheet page' : 'body-sheet'}>
          {/* The day it was written down the left, then who it was with, as a recurring note's entries have. */}
          {!page && (
          <div className="note-side">
            <span className="note-day" title={`${written.full}${note.updatedAt - note.createdAt > 60_000 ? `\nEdited ${ago(note.updatedAt).toLowerCase()}` : ''}`}>
              <span>{written.weekday}</span>
              <b>{written.day}</b>
              <span>{written.month}</span>
            </span>
            {/* Who it was with: for a one-off meeting or chat. They show by it in What I Did. */}
            <span className={people.length ? 'entry-people' : 'entry-people empty'}>
              <ParticipantsChip value={people} data={data} setData={setData} label="With" onChange={(p) => onChange({ people: p })} />
            </span>
          </div>
          )}
          <div className="note-main">
          <MarkdownEditor
            ref={body}
            className="note-body"
            label="Note"
            value={main}
            placeholder="Start writing… @ to mention someone"
            lineHint={page ? 'Type / for to-dos, headings, tables and more' : undefined}
            onChange={(b) => onChange({ body: joinOutcome(b, outcome) })}
            imagePrefix={note.title}
            fileDir={noteDir(note, data.collections ?? [])}
            people={data.people}
            onAddPerson={addPersonNamed}
          />
          {/* What came of it: shows under the note in What I Did, like a recurring meeting's. */}
          {!page && <OutcomeLine value={outcome} data={data} onAddPerson={addPersonNamed} onChange={(o) => onChange({ body: joinOutcome(main, o) })} />}
          <ScratchAttachments owner={note.id} data={data} setData={setData} onMoveIn={(t) => onChange({ body: joinOutcome(main.trim() ? `${main.trimEnd()}\n\n${t}` : t, outcome) })} />
          </div>
        </section>
      </div>
      {/* The tools down the right: on a page, for its one editor; on a one-off meeting, for its notes and Outcome. */}
      {page ? <NoteTools view={bodyView} words={words} /> : <NoteTools root={innerEl} />}
      {moveAt && <ContextMenu at={moveAt} items={moveItems} onClose={() => setMoveAt(null)} />}
    </div>
  );
}
