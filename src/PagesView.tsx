/**
 * Notes: one folder's general notes (Engineering, Personal…), as opposed to Meetings. A list on the left: the path back
 * up at the top, then the folders inside this one, then its own notes, newest edit first (narrowed by a #tag chip if you
 * like); and the note on the right: just a title and the text, no day, people or outcome. See mockups/folders.html.
 */
import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { askNewFolder, FOLDER_DRAG, moveFolder, NOTE_DRAG } from './Collections';
import { childrenOf, colorOf, noteCount, pathOf } from './folders';
import { PaneDivider } from './PaneDivider';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import { ago, restore, tagsOf, trashNote, uid, type Data, type Note } from './store';
import { firstImage, IMAGE_MD, NoteThumb } from './NoteImage';
import { withoutMarkers } from './actions';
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
  const home = cols.find((c) => c.id === collection);
  const path = pathOf(cols, collection);
  const color = colorOf(cols, collection);
  const folders = childrenOf(cols, collection);
  const all = data.notes.filter((n) => n.collection === collection && !n.entries).sort((a, b) => b.updatedAt - a.updatedAt);
  // #tags narrow the folder's own notes: the ones used here, most used first.
  const [tag, setTag] = useState<string | null>(null);
  const tagCounts = new Map<string, number>();
  for (const n of all) for (const t of tagsOf(n)) tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  const tags = [...tagCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8);
  const pages = tag && tagCounts.has(tag) ? all.filter((n) => tagsOf(n).includes(tag)) : all;
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(pages[0]?.id ?? null);
  const [fresh, setFresh] = useState<string | null>(null);
  const open = pages.find((n) => n.id === openId) ?? null;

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
    setOpenId(pages.find((n) => n.id !== gone.id)?.id ?? null);
    offerUndo(`Moved “${gone.title || 'Untitled'}” to Trash`, () => {
      setData((d) => restore(d, gone.id));
      setOpenId(gone.id);
    });
  };

  if (!home) return <div className="editor-empty">This folder has gone.</div>;
  const card = (n: Note) => {
    const source = withoutMarkers(n.body);
    const text = source.replace(IMAGE_MD, '').replace(/\s+/g, ' ').trim();
    const picture = firstImage(source);
    return (
      <button
        key={n.id}
        type="button"
        className={`note-card${picture ? ' has-thumb' : ''}${n.id === openId ? ' on' : ''}${n.id === fresh ? ' fresh' : ''}`}
        onClick={() => select(n.id)}
        draggable
        onDragStart={(e) => {
          e.dataTransfer.setData(NOTE_DRAG, n.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
      >
        <span className="note-card-main">
          <span className="note-card-title">{n.title.trim() || 'New note'}</span>
          <span className="note-card-date">Edited {ago(n.updatedAt).toLowerCase()}</span>
          <span className="note-card-snippet">{text || (picture ? '' : 'No additional text')}</span>
        </span>
        {picture && <NoteThumb src={picture} />}
      </button>
    );
  };

  return (
    <div className="notes pages">
      <div className="note-list">
        <header className="note-list-head">
          <div className="folder-crumbs">
            {path.slice(0, -1).map((c) => (
              <span key={c.id} style={{ display: 'contents' }}>
                <button type="button" className="crumb-up" title={`Go up to ${c.name} (⌘↑)`} onClick={() => onOpenFolder(c.id)}>
                  {c.name}
                </button>
                <Icon.ChevronRight className="crumb-sep" width={11} height={11} />
              </span>
            ))}
            <h2 className="collection-head">
              <i className="collection-dot" style={{ background: color }} />
              {home.name}
            </h2>
          </div>
          <button type="button" className="icon-btn" title={`New folder in ${home.name}`} onClick={() => askNewFolder(collection)}>
            <Icon.Folder />
          </button>
          <button type="button" className="icon-btn" title="New note" onClick={create}>
            <Icon.Compose />
          </button>
        </header>
        <div className="note-list-scroll">
          {folders.length > 0 && (
            <>
              <div className="folder-sec">Folders</div>
              {folders.map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className={`folder-row${dropOn === f.id ? ' drop' : ''}`}
                  onClick={() => onOpenFolder(f.id)}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(FOLDER_DRAG, f.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    if (!e.dataTransfer.types.includes(NOTE_DRAG) && !e.dataTransfer.types.includes(FOLDER_DRAG)) return;
                    e.preventDefault();
                    setDropOn(f.id);
                  }}
                  onDragLeave={() => setDropOn(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropOn(null);
                    const note = e.dataTransfer.getData(NOTE_DRAG);
                    const folder = e.dataTransfer.getData(FOLDER_DRAG);
                    if (note) moveNote(setData, note, f.id);
                    else if (folder && folder !== f.id) moveFolder(setData, folder, f.id);
                  }}
                >
                  <Icon.Folder width={16} height={16} className="tree-folder" style={{ color }} />
                  <span className="folder-name">{f.name}</span>
                  <span className="nav-count">{noteCount(data, f.id) || ''}</span>
                  <Icon.ChevronRight width={12} height={12} />
                </button>
              ))}
              {all.length > 0 && <div className="folder-sec">Notes</div>}
            </>
          )}
          {tags.length > 0 && all.length > 2 && (
            <div className="folder-chips" role="radiogroup" aria-label="Narrow by tag">
              <button type="button" role="radio" aria-checked={!tag} className={`folder-chip${!tag ? ' on' : ''}`} onClick={() => setTag(null)}>
                All {all.length}
              </button>
              {tags.map(([t, n]) => (
                <button key={t} type="button" role="radio" aria-checked={tag === t} className={`folder-chip tag${tag === t ? ' on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>
                  #{t} {n}
                </button>
              ))}
            </div>
          )}
          {pages.map(card)}
          {!all.length && !folders.length && (
            <button type="button" className="note-hint" onClick={create}>
              No notes in {home.name} yet. Start one.
            </button>
          )}
        </div>
      </div>
      <PaneDivider kind="list" />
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
            <p>Pick a note, or start a new one.</p>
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
