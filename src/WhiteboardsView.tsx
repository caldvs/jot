/**
 * Whiteboards: every board down the left, newest change first, and the open one beside it to draw on (Excalidraw,
 * BoardCanvas.tsx). A board can be attached to a meeting day; then it says which, and that day shows it too.
 */
import { lazy, Suspense, useEffect, useState, type Dispatch, type SetStateAction } from 'react';
import * as Icon from './icons';
import { boardName, boardOwner, newBoard, unnamed, wanted } from './boards';
import { OwnerLink } from './ScratchesView';
import { useOfferUndo } from './Undo';
import { useDiscard } from './Discard';
import type { Board, Data } from './store';

const BoardCanvas = lazy(() => import('./BoardCanvas'));

export const edited = (t: number) => {
  const d = new Date(t);
  const today = new Date().toDateString() === d.toDateString();
  return today ? d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

/** A meeting day, as "Sat 28 Nov". */
const day = (date: string) => new Date(`${date}T12:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });

export function WhiteboardsView({ data, setData, openNote }: { data: Data; setData: Dispatch<SetStateAction<Data>>; openNote: (id: string) => void }) {
  const boards = [...(data.boards ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const [openId, setOpenId] = useState<string | null>(() => {
    const w = wanted.id;
    wanted.id = null;
    return w ?? boards[0]?.id ?? null;
  });
  useEffect(() => {
    const onOpen = (e: Event) => {
      wanted.id = null;
      setOpenId((e as CustomEvent<string>).detail);
    };
    window.addEventListener('jot:open-board', onOpen);
    return () => window.removeEventListener('jot:open-board', onOpen);
  }, []);
  const open = boards.find((b) => b.id === openId) ?? null;
  const offerUndo = useOfferUndo();

  const add = () => {
    const made = newBoard(data);
    setData(() => made.data);
    setOpenId(made.id);
  };
  const update = (id: string, patch: Partial<Board>) => setData((d) => ({ ...d, boards: (d.boards ?? []).map((b) => (b.id === id ? { ...b, ...patch, updatedAt: Date.now() } : b)) }));
  // Right-click a whiteboard to discard it (with a warning when it's in a meeting).
  const discard = useDiscard(data, setData, (d) => d.item.id === openId && setOpenId(boards.find((x) => x.id !== d.item.id)?.id ?? null));
  const remove = (b: Board) => {
    setData((d) => ({ ...d, boards: (d.boards ?? []).filter((x) => x.id !== b.id) }));
    setOpenId(boards.find((x) => x.id !== b.id)?.id ?? null);
    offerUndo(`Deleted the whiteboard “${boardName(data, b)}”`, () => {
      setData((d) => ({ ...d, boards: [...(d.boards ?? []).filter((x) => x.id !== b.id), b] }));
      setOpenId(b.id);
    });
  };

  return (
    <div className="people-split boards-page">
      <div className="people-list">
        <header className="page-head small">
          <h1>Whiteboards</h1>
          <button type="button" className="icon-btn" title="New whiteboard" onClick={add}>
            <Icon.Plus width={16} height={16} />
          </button>
        </header>
        {boards.map((b) => {
          const at = boardOwner(data, b);
          return (
            <button key={b.id} type="button" className={b.id === openId ? 'person-row board-row on' : 'person-row board-row'} onClick={() => setOpenId(b.id)} onContextMenu={(e) => discard.open(e, { kind: 'board', item: b })}>
              <span className="board-row-title">
                <span className="board-row-text">{boardName(data, b)}</span>
              </span>
              <span className="board-row-sub">
                {at ? `${at.note.title.trim() || 'Meeting'} · ${at.date ? day(at.date) : edited(b.updatedAt)}` : edited(b.updatedAt)}
              </span>
            </button>
          );
        })}
        {discard.element}
        {!boards.length && <p className="boards-none">No whiteboards yet. Start one with +, from a meeting day, or on the scratch pad (⌃⌥N, ⌘2).</p>}
      </div>
      {open ? (
        <BoardEditor key={open.id} board={open} data={data} onUpdate={(p) => update(open.id, p)} onDelete={() => remove(open)} openNote={openNote} />
      ) : (
        <div className="tpls-empty">
          <button type="button" className="scratch-btn primary" onClick={add}>
            New whiteboard
          </button>
        </div>
      )}
    </div>
  );
}

function BoardEditor({ board, data, onUpdate, onDelete, openNote }: { board: Board; data: Data; onUpdate: (p: Partial<Board>) => void; onDelete: () => void; openNote: (id: string) => void }) {
  // A board without a name of its own shows an empty field, with what it's called (its first text) as the hint.
  const own = unnamed(data, board) ? '' : board.title;
  const [title, setTitle] = useState(own);
  const rename = () => {
    const t = title.trim();
    if (t !== own) onUpdate({ title: t });
  };
  return (
    <div className="board-editor">
      <div className="editor-bar board-bar">
        <input
          className="board-title"
          value={title}
          aria-label="Whiteboard name"
          placeholder={boardName(data, board)}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={rename}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === 'Escape') (e.currentTarget as HTMLInputElement).blur();
            e.stopPropagation();
          }}
        />
        <OwnerLink data={data} id={board.for} openNote={openNote} />
        <span className="editor-actions">
          <button type="button" className="icon-btn" title="Delete whiteboard" onClick={onDelete}>
            <Icon.Trash />
          </button>
        </span>
      </div>
      <Suspense fallback={<div className="board-canvas board-loading">Opening the whiteboard…</div>}>
        <BoardCanvas scene={board.scene} name={boardName(data, board)} onSave={(scene) => onUpdate({ scene })} />
      </Suspense>
    </div>
  );
}
