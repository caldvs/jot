/**
 * Scratch pads saved into a meeting (⌃⌥N, then ⌘S) as attachment chips under its notes: click one to read it, then
 * move it into the notes, copy it, or delete it (with Undo). See Scratch in store.ts and scratchSave.ts. Whiteboards
 * attached to it are drawn right there, under the chips (BoardEmbed), and open full size in Whiteboards.
 */
import { lazy, Suspense, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { Board, Data, Scratch } from './store';
import * as Icon from './icons';
import { newBoard, showBoard } from './boards';
import { useOfferUndo } from './Undo';

const BoardCanvas = lazy(() => import('./BoardCanvas'));

const time = (t: number) =>
  new Date(t).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
const when = (t: number) => `${new Date(t).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}, ${time(t)}`;
const firstLine = (s: string) =>
  s
    .split('\n')
    .find((l) => l.trim())
    ?.trim() ?? '';

export function DocIcon({ size = 17 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M14 3v5h5" />
      <path d="M9 13h7M9 17h5" />
    </svg>
  );
}

/** The scratches attached to one meeting entry or note (`owner` is its id). Nothing when there are none. */
export function ScratchAttachments({ owner, data, setData, onMoveIn }: { owner: string; data: Data; setData: Dispatch<SetStateAction<Data>>; onMoveIn: (text: string) => void }) {
  const mine = (data.scratches ?? []).filter((s) => s.for === owner);
  const boards = (data.boards ?? []).filter((b) => b.for === owner);
  const [open, setOpen] = useState<string | null>(null);
  const offerUndo = useOfferUndo();
  if (!mine.length && !boards.length) return null;
  const shown = mine.find((s) => s.id === open);
  // The meeting it's in: the note itself (a one-off) or the meeting whose entry it's on.
  const meeting = data.notes.find((n) => n.id === owner || n.entries?.some((e) => e.id === owner));
  const title = meeting?.title.trim() || 'Untitled meeting';

  const remove = (s: Scratch) =>
    setData((d) => ({
      ...d,
      scratches: (d.scratches ?? []).filter((x) => x.id !== s.id),
    }));
  const putBack = (s: Scratch) =>
    setData((d) => ({
      ...d,
      scratches: [...(d.scratches ?? []).filter((x) => x.id !== s.id), s],
    }));

  return (
    <div className="scratch-atts" onMouseDown={(e) => e.stopPropagation()}>
      {mine.map((s) => {
        const lines = s.text.split('\n').filter((l) => l.trim()).length;
        return (
          <button key={s.id} type="button" className="scratch-att" data-scratch={s.id} title={`Scratch from ${when(s.createdAt)}`} onClick={() => setOpen(s.id)}>
            <span className="scratch-att-icon">
              <DocIcon />
            </span>
            <span className="scratch-att-text">
              <span className="scratch-att-title">Scratch · {time(s.createdAt)}</span>
              <span className="scratch-att-sub">
                {firstLine(s.text)} · {lines} {lines === 1 ? 'line' : 'lines'}
              </span>
            </span>
          </button>
        );
      })}
      {boards.map((b) => (
        <BoardEmbed key={b.id} board={b} setData={setData} />
      ))}
      {shown &&
        createPortal(
          <ScratchViewer
            title={title}
            scratch={shown}
            onClose={() => setOpen(null)}
            onMoveIn={() => {
              onMoveIn(shown.text);
              remove(shown);
              setOpen(null);
            }}
            onDelete={() => {
              remove(shown);
              setOpen(null);
              offerUndo('Deleted the scratch', () => putBack(shown));
            }}
          />,
          document.body,
        )}
    </div>
  );
}

/**
 * A whiteboard drawn in the note. Until you click into it, it's a picture you scroll past (the wheel moves the note,
 * not the canvas); click it to draw, click outside to be done. ↗ opens it full size in Whiteboards.
 */
function BoardEmbed({ board, setData }: { board: Board; setData: Dispatch<SetStateAction<Data>> }) {
  const [live, setLive] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!live) return;
    const away = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setLive(false);
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, [live]);
  const save = (scene: string) => setData((d) => ({ ...d, boards: (d.boards ?? []).map((x) => (x.id === board.id ? { ...x, scene, updatedAt: Date.now() } : x)) }));
  return (
    <div ref={box} className={`board-embed${live ? ' live' : ''}`} data-board={board.id}>
      <div className="board-embed-head">
        <Icon.Whiteboard width={14} height={14} />
        <span className="board-embed-title">{board.title || 'Whiteboard'}</span>
        {!live && <span className="board-embed-hint">Click to draw</span>}
        <button type="button" className="icon-btn sm" title="Open full size in Whiteboards" onClick={() => showBoard(board.id)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M9.5 2.5h4v4M13.5 2.5L8.5 7.5M6.5 3.5h-3v9h9v-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>
      <div className="board-embed-canvas">
        <Suspense fallback={<div className="board-canvas board-loading">Opening the whiteboard…</div>}>
          <BoardCanvas scene={board.scene} name={board.title} onSave={save} />
        </Suspense>
        {!live && <div className="board-embed-cover" onMouseDown={() => setLive(true)} />}
      </div>
    </div>
  );
}

function ScratchViewer({ title, scratch, onClose, onMoveIn, onDelete }: { title: string; scratch: Scratch; onClose: () => void; onMoveIn: () => void; onDelete: () => void }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="scratch-view-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="scratch-view" role="dialog" aria-label={`Scratch from ${when(scratch.createdAt)}`}>
        <div className="scratch-view-head">
          <span className="scratch-name">Scratch</span>
          <span className="scratch-view-when">
            {when(scratch.createdAt)} · in {title}
          </span>
          <button type="button" className="scratch-view-x" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="scratch-view-text">{scratch.text}</div>
        <div className="scratch-view-foot">
          <button type="button" className="scratch-btn ghost-danger" onClick={onDelete}>
            Delete
          </button>
          <span style={{ flex: 1 }} />
          <button
            type="button"
            className="scratch-btn"
            onClick={() => {
              void navigator.clipboard?.writeText(`${title} · ${when(scratch.createdAt)}\n\n${scratch.text}`).then(() => setCopied(true));
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="scratch-btn primary" onClick={onMoveIn}>
            Move into notes
          </button>
        </div>
      </div>
    </div>
  );
}

/** Starts a whiteboard attached to this meeting day or note (`owner`, its id), and opens it. */
export function NewBoardButton({ owner, setData, small }: { owner: string; setData: Dispatch<SetStateAction<Data>>; small?: boolean }) {
  return (
    <button
      type="button"
      className={small ? 'icon-btn sm' : 'icon-btn'}
      title="New whiteboard, attached here"
      onClick={() => {
        let id = '';
        setData((d) => {
          const made = newBoard(d, owner);
          id = made.id;
          return made.data;
        });
        setTimeout(() => id && showBoard(id));
      }}
    >
      <Icon.Whiteboard width={small ? 14 : 17} height={small ? 14 : 17} />
    </button>
  );
}
