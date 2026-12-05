/**
 * Notes in the sidebar, as a tree (mockups/folders.html): every folder is a folder shape in its top folder's colour,
 * and ▸ opens one in place, showing its folders and then its notes, A–Z. There's no list of notes beside the open
 * one: this is it. The count on a closed folder is every note inside, all the way down.
 * + makes a top-level folder; hovering a folder offers a new note in it and its menu; right-click one to make a folder
 * inside, rename it (and recolour a top-level one), move it to the top, or delete it. Drag a note or a folder onto a
 * folder to move it there; hold it over a closed folder and it opens. Making or editing one is a small sheet: a name,
 * and for a top-level one a colour.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type DragEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import * as Icon from './icons';
import { ContextMenu } from './ContextMenu';
import { useOfferUndo } from './Undo';
import { COLLECTION_COLORS, restore, trashNote, uid, type Collection, type Data } from './store';
import { moveNote } from './PagesView';
import { canNest, childrenOf, colorOf, noteCount, pathOf, TOP, within } from './folders';

type Sheet = { at: { x: number; y: number }; editing?: Collection; moving?: string; inside?: string };

/** What's being dragged: a note or a folder, by id. */
export const NOTE_DRAG = 'application/x-jot-note';
export const FOLDER_DRAG = 'application/x-jot-folder';

/** Which folders are open in the sidebar, kept between launches. */
const OPEN = 'jot.openFolders';
const readOpen = () => {
  try {
    return new Set<string>(JSON.parse(localStorage.getItem(OPEN) ?? '[]'));
  } catch {
    return new Set<string>();
  }
};

/** Moves a folder inside another (or to the top, with `into` undefined). Not into itself or one of its own. */
export function moveFolder(setData: Dispatch<SetStateAction<Data>>, id: string, into: string | undefined) {
  setData((d) => {
    const cols = d.collections ?? [];
    if (!canNest(cols, id, into) || cols.find((c) => c.id === id)?.parent === into) return d;
    return { ...d, collections: cols.map((c) => (c.id === id ? { ...c, parent: into, color: into ? colorOf(cols, into) : c.color } : c)) };
  });
}

/** Asks the sidebar for a new folder inside `parent` (from the list's header, say). */
export const askNewFolder = (parent?: string) => window.dispatchEvent(new CustomEvent('jot:new-folder', { detail: parent }));

export function CollectionsNav({
  data,
  setData,
  current,
  onOpen,
  onOpenNote,
  onGone,
  rail,
}: {
  data: Data;
  setData: Dispatch<SetStateAction<Data>>;
  /** The folder on screen, if any. */
  current: string | null;
  onOpen: (id: string) => void;
  /** Open one of the notes in the tree. */
  onOpenNote: (id: string) => void;
  /** The folder on screen was deleted: go somewhere that still exists. */
  onGone: () => void;
  rail: boolean;
}) {
  const collections = data.collections ?? [];
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [menu, setMenu] = useState<{ at: { x: number; y: number }; c: Collection } | null>(null);
  const [open, setOpenSet] = useState(readOpen);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const hoverOpen = useRef<{ id: string; timer: number } | null>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const offerUndo = useOfferUndo();
  // The note open beside the tree (PagesView says), to mark it.
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    const on = (e: Event) => setShown((e as CustomEvent<string | null>).detail);
    window.addEventListener('jot:page-shown', on);
    return () => window.removeEventListener('jot:page-shown', on);
  }, []);
  // A new note in this folder: show the folder, then start one there.
  const newNoteIn = (id: string) => {
    if (current !== id) onOpen(id);
    setOpen(id, true);
    setTimeout(() => window.dispatchEvent(new CustomEvent('jot:new-note', { detail: false })));
  };

  const setOpen = (id: string, on: boolean) =>
    setOpenSet((s) => {
      if (s.has(id) === on) return s;
      const next = new Set(s);
      if (on) next.add(id);
      else next.delete(id);
      localStorage.setItem(OPEN, JSON.stringify([...next]));
      return next;
    });
  // The folder on screen is always visible: the folders it's inside open.
  useEffect(() => {
    if (current) for (const c of pathOf(collections, current).slice(0, -1)) setOpen(c.id, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current, collections.length]);

  // "New collection…" from a note's Move menu: make one, then move that note into it.
  // "New folder" from a folder's list: make one inside it.
  useEffect(() => {
    const spot = () => {
      const r = addBtn.current?.getBoundingClientRect();
      return { x: (r?.right ?? 200) + 8, y: r?.top ?? 200 };
    };
    const onNew = (e: Event) => setSheet({ at: spot(), moving: (e as CustomEvent<string | undefined>).detail });
    const onFolder = (e: Event) => setSheet({ at: spot(), inside: (e as CustomEvent<string | undefined>).detail });
    window.addEventListener('jot:new-collection', onNew);
    window.addEventListener('jot:new-folder', onFolder);
    return () => {
      window.removeEventListener('jot:new-collection', onNew);
      window.removeEventListener('jot:new-folder', onFolder);
    };
  }, []);

  const save = (name: string, color: string) => {
    const s = sheet!;
    setSheet(null);
    if (s.editing) {
      const id = s.editing.id;
      setData((d) => {
        const cols = d.collections ?? [];
        const mine = within(cols, id);
        // A top-level folder's new colour is its inner folders' too.
        return { ...d, collections: cols.map((c) => (c.id === id ? { ...c, name, color } : mine.has(c.id) && !s.editing!.parent ? { ...c, color } : c)) };
      });
      return;
    }
    const c: Collection = { id: uid(), name, color: s.inside ? colorOf(collections, s.inside) : color, createdAt: Date.now(), ...(s.inside ? { parent: s.inside } : {}) };
    setData((d) => ({ ...d, collections: [...(d.collections ?? []), c] }));
    if (s.inside) setOpen(s.inside, true);
    if (s.moving) moveNote(setData, s.moving, c.id);
    else setTimeout(() => onOpen(c.id));
  };
  // Deleting a folder deletes the folders inside it and puts all their notes in the Trash (each can come back, to
  // Meetings); Undo brings the lot back.
  const remove = (c: Collection) => {
    const ids = within(collections, c.id);
    const gone = collections.filter((x) => ids.has(x.id));
    const notes = data.notes.filter((n) => n.collection && ids.has(n.collection)).map((n) => n.id);
    if (current && ids.has(current)) onGone();
    setData((d) => notes.reduce(trashNote, { ...d, collections: (d.collections ?? []).filter((x) => !ids.has(x.id)) }));
    const inner = gone.length - 1;
    offerUndo(`Deleted “${c.name}”${inner ? ` and ${inner === 1 ? 'the folder' : `${inner} folders`} in it` : ''}${notes.length ? `, ${notes.length === 1 ? 'one note' : `${notes.length} notes`} to Trash` : ''}`, () =>
      setData((d) => notes.reduce(restore, { ...d, collections: [...(d.collections ?? []), ...gone] })),
    );
  };

  // Dropping a note or a folder onto a folder.
  const dragKind = (e: DragEvent) => (e.dataTransfer.types.includes(NOTE_DRAG) ? 'note' : e.dataTransfer.types.includes(FOLDER_DRAG) ? 'folder' : null);
  const over = (e: DragEvent, c: Collection) => {
    if (!dragKind(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (dropOn !== c.id) setDropOn(c.id);
    // Held over a closed folder with folders inside: it opens, so you can go deeper.
    if (hoverOpen.current?.id !== c.id) {
      if (hoverOpen.current) clearTimeout(hoverOpen.current.timer);
      hoverOpen.current = { id: c.id, timer: window.setTimeout(() => setOpen(c.id, true), 700) };
    }
  };
  const endDrag = () => {
    setDropOn(null);
    if (hoverOpen.current) clearTimeout(hoverOpen.current.timer);
    hoverOpen.current = null;
  };
  const drop = (e: DragEvent, c: Collection) => {
    e.preventDefault();
    endDrag();
    const note = e.dataTransfer.getData(NOTE_DRAG);
    const folder = e.dataTransfer.getData(FOLDER_DRAG);
    if (note) moveNote(setData, note, c.id);
    else if (folder && folder !== c.id) {
      moveFolder(setData, folder, c.id);
      setOpen(c.id, true);
    }
  };

  const noteRow = (id: string, title: string, depth: number) => (
    <button
      key={id}
      type="button"
      className={`nav tree-row tree-note${shown === id ? ' on' : ''}`}
      style={{ paddingLeft: 8 + depth * 14, '--depth': depth } as CSSProperties}
      draggable
      onDragStart={(e) => {
        e.dataTransfer.setData(NOTE_DRAG, id);
        e.dataTransfer.effectAllowed = 'move';
      }}
      onClick={() => onOpenNote(id)}
    >
      <span className="tree-twisty none" />
      <span className="nav-icon">
        <Icon.Note width={14} height={14} className="tree-note-icon" />
      </span>
      <span className="nav-label">{title.trim() || 'New note'}</span>
    </button>
  );

  const row = (c: Collection, depth: number) => {
    const kids = childrenOf(collections, c.id);
    const notes = rail
      ? []
      : data.notes.filter((n) => n.collection === c.id && !n.entries).sort((a, b) => (a.title.trim() || 'New note').localeCompare(b.title.trim() || 'New note', undefined, { sensitivity: 'base' }));
    const isOpen = open.has(c.id) && !rail;
    const count = noteCount(data, c.id);
    return (
      <div key={c.id} className="tree-node">
        <button
          type="button"
          className={`nav tree-row${current === c.id && !shown ? ' on' : ''}${dropOn === c.id ? ' drop' : ''}`}
          style={depth ? ({ paddingLeft: 8 + depth * 14, '--depth': depth } as CSSProperties) : undefined}
          title={rail ? `${c.name} · ${count}` : undefined}
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(FOLDER_DRAG, c.id);
            e.dataTransfer.effectAllowed = 'move';
          }}
          onDragOver={(e) => over(e, c)}
          onDragLeave={() => dropOn === c.id && setDropOn(null)}
          onDragEnd={endDrag}
          onDrop={(e) => drop(e, c)}
          onClick={() => {
            // A folder opens in place as it opens on screen; pressing the one on screen again closes it.
            if (current === c.id) setOpen(c.id, !isOpen);
            else {
              onOpen(c.id);
              setOpen(c.id, true);
            }
          }}
          onContextMenu={(e) => {
            e.preventDefault();
            setMenu({ at: { x: e.clientX, y: e.clientY }, c });
          }}
        >
          {!rail && (
            <span
              className={`tree-twisty${kids.length || notes.length ? '' : ' none'}${isOpen ? ' open' : ''}`}
              role="button"
              aria-label={isOpen ? `Close ${c.name}` : `Open ${c.name}`}
              onClick={(e) => {
                e.stopPropagation();
                if (kids.length || notes.length) setOpen(c.id, !isOpen);
              }}
            >
              <Icon.ChevronRight width={11} height={11} />
            </span>
          )}
          <span className="nav-icon">
            <Icon.Folder width={16} height={16} className="tree-folder" />
          </span>
          <span className="nav-label">{c.name}</span>
          {count > 0 && !isOpen && <span className="nav-count">{count}</span>}
          {!rail && (
            <span className="tree-acts">
              <span
                className="tree-act"
                role="button"
                aria-label={`New note in ${c.name}`}
                title={`New note in ${c.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  newNoteIn(c.id);
                }}
              >
                <Icon.Plus width={12} height={12} />
              </span>
              <span
                className="tree-act"
                role="button"
                aria-label={`More for ${c.name}`}
                title="More"
                onClick={(e) => {
                  e.stopPropagation();
                  const r = e.currentTarget.getBoundingClientRect();
                  setMenu({ at: { x: r.left, y: r.bottom + 4 }, c });
                }}
              >
                <Icon.More width={13} height={13} />
              </span>
            </span>
          )}
        </button>
        {isOpen && kids.map((k) => row(k, depth + 1))}
        {isOpen && notes.map((n) => noteRow(n.id, n.title, depth + 1))}
      </div>
    );
  };

  const tops = childrenOf(collections, undefined);
  // Notes in no folder, A–Z after the folders.
  const loose = rail ? [] : data.notes.filter((n) => n.collection === TOP && !n.entries).sort((a, b) => (a.title.trim() || 'New note').localeCompare(b.title.trim() || 'New note', undefined, { sensitivity: 'base' }));
  // Fold all: closes every open folder, or opens them all when none is.
  const anyOpen = collections.some((c) => open.has(c.id));
  const foldAll = () => {
    const next = anyOpen ? new Set<string>() : new Set(collections.map((c) => c.id));
    localStorage.setItem(OPEN, JSON.stringify([...next]));
    setOpenSet(next);
  };
  return (
    <div className="group collections">
      {/* Dropping a note on the heading takes it out of its folder, into Notes itself. */}
      <div
        className={`group-label with-add${dropOn === TOP ? ' drop' : ''}`}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes(NOTE_DRAG)) return;
          e.preventDefault();
          if (dropOn !== TOP) setDropOn(TOP);
        }}
        onDragLeave={() => dropOn === TOP && setDropOn(null)}
        onDrop={(e) => {
          e.preventDefault();
          endDrag();
          const note = e.dataTransfer.getData(NOTE_DRAG);
          if (note) moveNote(setData, note, TOP);
        }}
      >
        <span>Notes</span>
        {!rail && (
          <span className="group-acts">
            <button type="button" className="icon-btn sm" title="New note" aria-label="New note" onClick={() => newNoteIn(TOP)}>
              <Icon.Compose width={14} height={14} />
            </button>
            <button
              ref={addBtn}
              type="button"
              className="icon-btn sm"
              title="New folder"
              aria-label="New folder"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect();
                setSheet({ at: { x: r.right + 8, y: r.top } });
              }}
            >
              <Icon.FolderPlus width={14} height={14} />
            </button>
            <button type="button" className="icon-btn sm" title={anyOpen ? 'Close all folders' : 'Open all folders'} aria-label={anyOpen ? 'Close all folders' : 'Open all folders'} disabled={!collections.length} onClick={foldAll}>
              <Icon.UpDown width={14} height={14} />
            </button>
          </span>
        )}
      </div>
      <div className="tree">
        {tops.map((c) => row(c, 0))}
        {loose.map((n) => noteRow(n.id, n.title, 0))}
      </div>
      {!collections.length && !rail && (
        <button type="button" className="nav quiet" onClick={() => addBtn.current?.click()}>
          <span className="nav-icon">
            <Icon.Plus width={14} height={14} />
          </span>
          <span className="nav-label">New folder</span>
        </button>
      )}
      {menu && (
        <ContextMenu
          at={menu.at}
          onClose={() => setMenu(null)}
          items={[
            { label: 'New note', run: () => newNoteIn(menu.c.id) },
            { label: 'New folder inside', run: () => setSheet({ at: menu.at, inside: menu.c.id }) },
            { kind: 'sep' },
            { label: 'Rename…', run: () => setSheet({ at: menu.at, editing: menu.c }) },
            ...(menu.c.parent ? [{ label: 'Move to the top level', run: () => moveFolder(setData, menu.c.id, undefined) }] : []),
            { kind: 'sep' },
            { label: noteCount(data, menu.c.id) || childrenOf(collections, menu.c.id).length ? 'Delete, notes to Trash' : 'Delete', danger: true, run: () => remove(menu.c) },
          ]}
        />
      )}
      {sheet && (
        <CollectionSheet
          at={sheet.at}
          editing={sheet.editing}
          inside={sheet.inside ? collections.find((c) => c.id === sheet.inside) : sheet.editing?.parent ? collections.find((c) => c.id === sheet.editing!.parent) : undefined}
          taken={tops.length}
          onSave={save}
          onClose={() => setSheet(null)}
        />
      )}
    </div>
  );
}

/** A name, and for a top-level folder a colour: for a new folder, or to change one. */
function CollectionSheet({
  at,
  editing,
  inside,
  taken,
  onSave,
  onClose,
}: {
  at: { x: number; y: number };
  editing?: Collection;
  /** The folder it's (going) inside: then it shares that folder's colour and there's no choosing one. */
  inside?: Collection;
  /** How many top-level folders there are, so a new one starts on the next colour. */
  taken: number;
  onSave: (name: string, color: string) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(editing?.name ?? '');
  // Folders all look the same now; the colour is kept in the file only so older folders round-trip unchanged.
  const color = editing?.color ?? COLLECTION_COLORS[taken % COLLECTION_COLORS.length];
  const box = useRef<HTMLFormElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at]);
  useEffect(() => {
    const away = (e: Event) => !(e.target instanceof Node && box.current?.contains(e.target)) && onClose();
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, [onClose]);
  return createPortal(
    <form
      ref={box}
      className="collection-sheet"
      style={{ left: pos.x, top: pos.y }}
      onSubmit={(e) => {
        e.preventDefault();
        if (name.trim()) onSave(name.trim(), color);
      }}
      onKeyDown={(e) => e.key === 'Escape' && onClose()}
    >
      <label className="collection-sheet-label" htmlFor="collection-name">
        {editing ? 'Folder' : inside ? `New folder in ${inside.name}` : 'New folder'}
      </label>
      <input id="collection-name" autoFocus onFocus={(e) => e.currentTarget.select()} value={name} placeholder={inside ? 'Name, like Interviews' : 'Name, like Engineering'} onChange={(e) => setName(e.target.value)} />
      <div className="collection-sheet-btns">
        <button type="button" className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="submit" className="btn" disabled={!name.trim()}>
          {editing ? 'Save' : 'Create'}
        </button>
      </div>
    </form>,
    document.body,
  );
}
