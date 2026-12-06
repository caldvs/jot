/**
 * Discarding a scratch or a whiteboard from a right-click: a menu with "Discard…", then a small sheet that says what
 * goes. A scratch or whiteboard attached to a meeting or note goes from there too, so the sheet names it. Undo puts
 * it back. Used by the Scratches and Whiteboards lists and by the chips under a note (ScratchAttachments.tsx).
 */
import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type MouseEvent, type SetStateAction } from 'react';
import { createPortal } from 'react-dom';
import { ContextMenu } from './ContextMenu';
import { boardName, ownerOf } from './boards';
import { useOfferUndo } from './Undo';
import * as Icon from './icons';
import type { Board, Data, Scratch } from './store';

export type Discardable = { kind: 'scratch'; item: Scratch } | { kind: 'board'; item: Board };
type At = { x: number; y: number };

const firstLine = (s: string) => s.split('\n').find((l) => l.trim())?.trim() ?? '';

/** What it's called, as the lists show it. */
function nameOf(data: Data, d: Discardable) {
  return d.kind === 'scratch' ? firstLine(d.item.text) || 'Empty scratch' : boardName(data, d.item);
}

/** Where it's attached, in words: "Daniel Reyes, 1 Dec", or null. */
function attachedTo(data: Data, d: Discardable) {
  const at = ownerOf(data, d.item.for);
  if (!at) return null;
  const name = at.note.title.trim() || 'Untitled meeting';
  return at.date ? `${name}, ${new Date(`${at.date}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : name;
}

/**
 * The right-click menu and the sheet. `open` goes on a row's onContextMenu; render `element` once.
 * `onGone` runs when one is discarded (a list moves on to the next one).
 */
export function useDiscard(data: Data, setData: Dispatch<SetStateAction<Data>>, onGone?: (d: Discardable) => void) {
  const [menu, setMenu] = useState<{ at: At; d: Discardable } | null>(null);
  const [ask, setAsk] = useState<{ at: At; d: Discardable } | null>(null);
  const offerUndo = useOfferUndo();

  const discard = (d: Discardable) => {
    const name = nameOf(data, d);
    const key = d.kind === 'scratch' ? 'scratches' : 'boards';
    setData((x) => ({ ...x, [key]: ((x[key] ?? []) as { id: string }[]).filter((y) => y.id !== d.item.id) }));
    onGone?.(d);
    offerUndo(`Discarded ${d.kind === 'scratch' ? 'the scratch' : 'the whiteboard'} “${name}”`, () =>
      setData((x) => ({ ...x, [key]: [...((x[key] ?? []) as { id: string }[]).filter((y) => y.id !== d.item.id), d.item] })),
    );
  };

  const open = (e: MouseEvent, d: Discardable) => {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ at: { x: e.clientX, y: e.clientY }, d });
  };

  const element = (
    <>
      {menu && (
        <ContextMenu
          at={menu.at}
          items={[{ label: 'Discard…', icon: <Icon.Trash width={14} height={14} />, danger: true, run: () => setAsk(menu) }]}
          onClose={() => setMenu(null)}
        />
      )}
      {ask && (
        <DiscardSheet
          at={ask.at}
          what={ask.d.kind === 'scratch' ? 'scratch' : 'whiteboard'}
          name={nameOf(data, ask.d)}
          from={attachedTo(data, ask.d)}
          onClose={() => setAsk(null)}
          onDiscard={() => {
            setAsk(null);
            discard(ask.d);
          }}
        />
      )}
    </>
  );
  return { open, element };
}

/** "Discard this whiteboard?", by where you clicked, with what else it goes from. */
function DiscardSheet({ at, what, name, from, onClose, onDiscard }: { at: At; what: string; name: string; from: string | null; onClose: () => void; onDiscard: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(at);
  useLayoutEffect(() => {
    const r = box.current!.getBoundingClientRect();
    setPos({ x: Math.max(8, Math.min(at.x, window.innerWidth - r.width - 8)), y: Math.max(8, Math.min(at.y, window.innerHeight - r.height - 8)) });
  }, [at]);
  useEffect(() => {
    const away = (e: Event) => !(e.target instanceof Node && box.current?.contains(e.target)) && onClose();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('mousedown', away, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  return createPortal(
    <div ref={box} className="collection-sheet discard-sheet" role="alertdialog" aria-label={`Discard this ${what}?`} style={{ left: pos.x, top: pos.y }}>
      <p className="discard-title">Discard this {what}?</p>
      <p className="discard-name">“{name}”</p>
      <p className="discard-note">
        {from ? (
          <>
            It’s attached to <b>{from}</b>, so it will be removed from that note too.
          </>
        ) : (
          <>It isn’t attached to any notes.</>
        )}{' '}
        You can undo straight after.
      </p>
      <div className="collection-sheet-btns">
        <button type="button" className="btn secondary" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="btn danger" autoFocus onClick={onDiscard}>
          Discard
        </button>
      </div>
    </div>,
    document.body,
  );
}
