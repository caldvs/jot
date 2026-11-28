/**
 * Notes: one folder's general notes (Engineering, Personal…), as opposed to Meetings. The folder's notes are in the
 * sidebar's tree (Collections.tsx); this is just the open one: a title and the text, no day, people or outcome, with
 * New note and New folder at the start of its bar. See mockups/folders.html.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { askNewFolder } from './Collections';
import { pathOf } from './folders';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { restore, trashNote, uid, type Data, type Note } from './store';
import { isBlank } from './noteHelpers';
import { NoteEditor } from './NoteEditor';

type Props = { collection: string; data: Data; setData: Dispatch<SetStateAction<Data>>; onOpenFolder: (id: string) => void };

/** Moves a note into a collection (or back to Meetings), then shows it where it went. */
export function moveNote(setData: Dispatch<SetStateAction<Data>>, id: string, collection: string | undefined) {
  setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === id ? { ...n, collection, updatedAt: Date.now() } : n)) }));
  setTimeout(() => window.dispatchEvent(new CustomEvent('jot:goto-page', { detail: { collection, id } })));
}

/** A folder to start a new note in when it opens (the sidebar's New note, for a folder not on screen yet). */
export const newNoteWanted = { in: null as string | null };

export function PagesView({ collection, data, setData, onOpenFolder }: Props) {
  const cols = data.collections ?? [];
  const home = cols.find((c) => c.id === collection);
  const path = pathOf(cols, collection);
  const all = data.notes.filter((n) => n.collection === collection && !n.entries).sort((a, b) => b.updatedAt - a.updatedAt);
  const [openId, setOpenId] = useState<string | null>(all[0]?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = all.find((n) => n.id === openId) ?? null;
  // The sidebar's tree marks the note that's open.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('jot:page-shown', { detail: openId }));
  }, [openId]);
  useEffect(() => () => void window.dispatchEvent(new CustomEvent('jot:page-shown', { detail: null })), []);

  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-note', onOpen);
    return () => window.removeEventListener('jot:open-note', onOpen);
  }, []);
  // The palette's New note starts a note in this collection; so does the sidebar's.
  const createRef = useRef<() => void>(() => {});
  useEffect(() => {
    if (newNoteWanted.in === collection) {
      newNoteWanted.in = null;
      createRef.current();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, as the folder opens
  }, []);
  useEffect(() => {
    const onNew = () => createRef.current();
    window.addEventListener('jot:new-note', onNew);
    return () => window.removeEventListener('jot:new-note', onNew);
  }, []);

  // ⌘↑ goes up a folder, as in Finder (not while writing, where it goes to the top of the text).
  const upRef = useRef<string | undefined>(undefined);
  upRef.current = path.length > 1 ? path[path.length - 2].id : undefined;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.metaKey || e.key !== 'ArrowUp' || !upRef.current) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.('input, textarea, [contenteditable="true"]')) return;
      e.preventDefault();
      onOpenFolder(upRef.current);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onOpenFolder]);

  // Leaving a note nobody wrote anything in throws it away.
  const select = (id: string | null) => {
    if (open && open.id !== id && isBlank(open)) setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== open.id) }));
    setOpenId(id);
  };
  const create = () => {
    const now = Date.now();
    const n: Note = { id: uid(), title: '', body: '', createdAt: now, updatedAt: now, collection };
    setData((d) => ({ ...d, notes: [...d.notes, n] }));
    setFresh(n.id);
    select(n.id);
  };
  createRef.current = create;
  const update = (patch: Partial<Note>) =>
    setData((d) => ({ ...d, notes: d.notes.map((n) => (n.id === openId ? { ...n, ...patch, updatedAt: Date.now() } : n)) }));
  const offerUndo = useOfferUndo();
  const remove = () => {
    const gone = open;
    if (!gone) return;
    setData((d) => trashNote(d, gone.id));
    setOpenId(all.find((n) => n.id !== gone.id)?.id ?? null);
    offerUndo(`Moved “${gone.title || 'Untitled'}” to Trash`, () => {
      setData((d) => restore(d, gone.id));
      setOpenId(gone.id);
    });
  };

  if (!home) return <div className="editor-empty">This folder has gone.</div>;
  const lead = (
    <span className="page-lead">
      <button type="button" className="icon-btn" title="New note" onClick={create}>
        <Icon.Compose />
      </button>
      <button type="button" className="icon-btn" title={`New folder in ${home.name}`} onClick={() => askNewFolder(collection)}>
        <Icon.Folder />
      </button>
    </span>
  );

  return (
    <div className="notes pages solo">
      <div className="editor">
        {open ? (
          <NoteEditor
            key={open.id}
            page
            note={open}
            data={data}
            setData={setData}
            autoFocus={fresh === open.id}
            onChange={update}
            onDelete={remove}
            onMove={(to) => moveNote(setData, open.id, to)}
            onOpenFolder={onOpenFolder}
            actions={null}
            lead={lead}
          />
        ) : (
          <div className="editor-empty">
            <Icon.Note className="c-orange" width={40} height={40} />
            <p>{all.length ? 'Pick a note in the sidebar, or start a new one.' : `No notes in ${home.name} yet.`}</p>
            <div className="editor-empty-actions">
              <button type="button" className="btn" onClick={create}>
                New Note
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
