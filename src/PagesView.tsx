/**
 * Notes: one folder's general notes (or the ones in no folder, at Notes' top level) (Engineering, Personal…), as opposed to Meetings. Just the note: a title and the
 * text, no day, people or outcome. The folder's notes are listed in the sidebar's tree, under the folder
 * (Collections.tsx), so there's no list beside it. Opening a folder shows its latest note.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { childrenOf, pathOf, TOP } from './folders';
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

export function PagesView({ collection, data, setData, onOpenFolder }: Props) {
  const cols = data.collections ?? [];
  // Notes' own top level (notes in no folder) shows like a folder called Notes.
  const home = collection === TOP ? { name: 'Notes' } : cols.find((c) => c.id === collection);
  const path = pathOf(cols, collection);
  const folders = childrenOf(cols, collection);
  const all = data.notes.filter((n) => n.collection === collection && !n.entries).sort((a, b) => b.updatedAt - a.updatedAt);
  const pages = all;
  const [openId, setOpenId] = useState<string | null>(pages[0]?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = pages.find((n) => n.id === openId) ?? null;
  // The sidebar's tree marks the note that's open.
  useEffect(() => {
    window.dispatchEvent(new CustomEvent('jot:page-shown', { detail: open?.id ?? null }));
  }, [open?.id]);
  useEffect(() => () => void window.dispatchEvent(new CustomEvent('jot:page-shown', { detail: null })), []);

  useEffect(() => {
    const onOpen = (e: Event) => setOpenId((e as CustomEvent<string>).detail);
    window.addEventListener('jot:open-note', onOpen);
    return () => window.removeEventListener('jot:open-note', onOpen);
  }, []);
  // The palette's New note starts a note in this collection.
  const createRef = useRef<() => void>(() => {});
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

  // Leaving a note nobody wrote anything in throws it away: for another note here, or for anywhere else.
  const openRef = useRef(open);
  openRef.current = open;
  useEffect(
    () => () => {
      const left = openRef.current;
      if (left && isBlank(left)) setData((d) => ({ ...d, notes: d.notes.filter((n) => n.id !== left.id || !isBlank(n)) }));
    },
    [setData],
  );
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
    setOpenId(pages.find((n) => n.id !== gone.id)?.id ?? null);
    offerUndo(`Moved “${gone.title || 'Untitled'}” to Trash`, () => {
      setData((d) => restore(d, gone.id));
      setOpenId(gone.id);
    });
  };

  if (!home) return <div className="editor-empty">This folder has gone.</div>;
  // No list beside the note: the notes are in the sidebar's tree (Collections.tsx).
  return (
    <div className="notes pages">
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
          />
        ) : (
          <div className="editor-empty">
            <Icon.Note className="c-orange" width={40} height={40} />
            <p>{pages.length || folders.length ? `Pick a note in ${home.name}, or start a new one.` : `No notes in ${home.name} yet.`}</p>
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
