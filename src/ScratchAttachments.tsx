/**
 * Scratch pads saved into a meeting (⌃⌥N, then ⌘S) as attachment chips under its notes: click one to read it, then
 * move it into the notes, copy it, or delete it (with Undo). See Scratch in store.ts and scratchSave.ts. Whiteboards
 * attached to it are drawn right there, under the chips (BoardEmbed), and open full size in Whiteboards.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import type { Board, Data, Scratch } from './store';
import * as Icon from './icons';
import { boardName, newBoard, showBoard } from './boards';
import { useOfferUndo } from './Undo';
import { useDiscard } from './Discard';
import { BoardDrag } from './BoardDrag';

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
  // The whiteboard opened below the chips to draw in. They all start closed, as chips.
  const [board, setBoard] = useState<string | null>(null);
  const offerUndo = useOfferUndo();
  // Right-click a chip to discard it: it goes from this note and from Scratches or Whiteboards.
  const discard = useDiscard(data, setData, (d) => (d.kind === 'board' ? setBoard((x) => (x === d.item.id ? null : x)) : setOpen((x) => (x === d.item.id ? null : x))));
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
          <button key={s.id} type="button" className="scratch-att" data-scratch={s.id} title={`Scratch from ${when(s.createdAt)}`} onClick={() => setOpen(s.id)} onContextMenu={(e) => discard.open(e, { kind: 'scratch', item: s })}>
            <span className="scratch-att-icon">
              <DocIcon />
            </span>
            <span className="scratch-att-text">
              <span className="scratch-att-title">{firstLine(s.text) || 'Scratch'}</span>
              <span className="scratch-att-sub">
                Scratch · {time(s.createdAt)} · {lines} {lines === 1 ? 'line' : 'lines'}
              </span>
            </span>
          </button>
        );
      })}
      {boards.map((b) => (
        <BoardChip key={b.id} board={b} name={boardName(data, b)} open={board === b.id} onClick={() => setBoard((x) => (x === b.id ? null : b.id))} onContextMenu={(e) => discard.open(e, { kind: 'board', item: b })} />
      ))}
      {boards
        .filter((b) => b.id === board)
        .map((b) => (
          <BoardEmbed key={b.id} board={b} name={boardName(data, b)} setData={setData} onClose={() => setBoard(null)} />
        ))}
      {discard.element}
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
/** What's drawn on a board, as plain JSON elements (enough for the chip's little preview). */
type Shape = { type: string; x: number; y: number; width: number; height: number; points?: [number, number][]; isDeleted?: boolean };
const shapes = (scene: string): Shape[] => {
  try {
    return ((JSON.parse(scene).elements ?? []) as Shape[]).filter((e) => !e.isDeleted && Number.isFinite(e.x) && Number.isFinite(e.y));
  } catch {
    return [];
  }
};

/**
 * A rough sketch of the board for its chip: boxes, circles, lines and text bars, scaled to fit. Drawn by hand from the
 * scene so a meeting with boards doesn't have to load Excalidraw until one is opened.
 */
function BoardThumb({ scene }: { scene: string }) {
  const els = useMemo(() => shapes(scene), [scene]);
  const W = 44;
  const H = 32;
  if (!els.length)
    return (
      <span className="board-att-thumb empty">
        <Icon.Whiteboard width={15} height={15} />
      </span>
    );
  const xs = els.flatMap((e) => [e.x, e.x + e.width]);
  const ys = els.flatMap((e) => [e.y, e.y + e.height]);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0 || 1, Math.max(...ys) - y0 || 1];
  const k = Math.min((W - 8) / w, (H - 8) / h);
  const ox = (W - w * k) / 2;
  const oy = (H - h * k) / 2;
  const X = (x: number) => ox + (x - x0) * k;
  const Y = (y: number) => oy + (y - y0) * k;
  return (
    <svg className="board-att-thumb" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      {els.slice(0, 80).map((e, i) => {
        const [x, y, ww, hh] = [X(Math.min(e.x, e.x + e.width)), Y(Math.min(e.y, e.y + e.height)), Math.abs(e.width) * k, Math.abs(e.height) * k];
        if (e.type === 'rectangle' || e.type === 'frame') return <rect key={i} x={x} y={y} width={ww} height={hh} rx={1.5} />;
        if (e.type === 'diamond') return <path key={i} d={`M${x + ww / 2} ${y}L${x + ww} ${y + hh / 2}L${x + ww / 2} ${y + hh}L${x} ${y + hh / 2}Z`} />;
        if (e.type === 'ellipse') return <ellipse key={i} cx={x + ww / 2} cy={y + hh / 2} rx={ww / 2} ry={hh / 2} />;
        if (e.type === 'text') return <rect key={i} className="txt" x={x} y={y + hh * 0.3} width={ww} height={Math.max(1, hh * 0.4)} rx={0.5} />;
        if (e.points?.length) return <polyline key={i} className="ln" points={e.points.map(([px, py]) => `${X(e.x + px)},${Y(e.y + py)}`).join(' ')} />;
        return <rect key={i} x={x} y={y} width={ww} height={hh} rx={1} />;
      })}
    </svg>
  );
}

/** A whiteboard's chip, beside the scratches: click to draw in it below, or drag it into Teams as a picture. */
function BoardChip({ board, name, open, onClick, onContextMenu }: { board: Board; name: string; open: boolean; onClick: () => void; onContextMenu: (e: React.MouseEvent) => void }) {
  const n = shapes(board.scene).length;
  return (
    <BoardDrag board={board} name={name} className="board-att-drag">
      <button type="button" className={`scratch-att board-att${open ? ' on' : ''}`} data-board-chip={board.id} title={open ? 'Close the whiteboard' : 'Draw in the whiteboard'} onClick={onClick} onContextMenu={onContextMenu}>
        <BoardThumb scene={board.scene} />
        <span className="scratch-att-text">
          <span className="scratch-att-title">{name}</span>
          <span className="scratch-att-sub">
            {name === 'Whiteboard' ? '' : 'Whiteboard · '}
            {time(board.createdAt)} · {n ? `${n} ${n === 1 ? 'shape' : 'shapes'}` : 'empty'}
          </span>
        </span>
      </button>
    </BoardDrag>
  );
}

/** The opened whiteboard, under the chips. Click outside it (or its chip, or ×) and it folds away; drawing is saved. */
function BoardEmbed({ board, name, setData, onClose }: { board: Board; name: string; setData: Dispatch<SetStateAction<Data>>; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: MouseEvent) => {
      const t = e.target as Element;
      if (box.current?.contains(t) || t.closest?.(`[data-board-chip="${board.id}"]`)) return;
      onClose();
    };
    window.addEventListener('mousedown', away, true);
    return () => window.removeEventListener('mousedown', away, true);
  }, [board.id, onClose]);
  const save = (scene: string) => setData((d) => ({ ...d, boards: (d.boards ?? []).map((x) => (x.id === board.id ? { ...x, scene, updatedAt: Date.now() } : x)) }));
  return (
    <div ref={box} className="board-embed live" data-board={board.id}>
      <div className="board-embed-head">
        <Icon.Whiteboard width={14} height={14} />
        <span className="board-embed-title">{name}</span>
        <button type="button" className="icon-btn sm" title="Open full size in Whiteboards" onClick={() => showBoard(board.id)}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M9.5 2.5h4v4M13.5 2.5L8.5 7.5M6.5 3.5h-3v9h9v-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <button type="button" className="icon-btn sm board-embed-x" title="Close" aria-label="Close the whiteboard" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="board-embed-canvas">
        <Suspense fallback={<div className="board-canvas board-loading">Opening the whiteboard…</div>}>
          <BoardCanvas scene={board.scene} name={name} onSave={save} />
        </Suspense>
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
