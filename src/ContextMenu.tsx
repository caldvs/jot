/**
 * A right-click menu: placed at the pointer, kept on screen, with submenus that open to the side.
 * Closes on Escape, a click elsewhere, scrolling, or leaving the window.
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

export type MenuItem =
  | { kind?: 'item'; label: ReactNode; icon?: ReactNode; hint?: string; checked?: boolean; danger?: boolean; disabled?: boolean; run: () => void }
  | { kind: 'sub'; label: ReactNode; icon?: ReactNode; items: MenuItem[]; footer?: ReactNode }
  | { kind: 'sep' }
  | { kind: 'head'; label: ReactNode };

export function ContextMenu({ at, items, onClose, footer }: { at: { x: number; y: number }; items: MenuItem[]; onClose: () => void; footer?: ReactNode }) {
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
    window.addEventListener('scroll', away, true);
    window.addEventListener('keydown', key);
    window.addEventListener('blur', onClose);
    window.addEventListener('resize', onClose);
    return () => {
      window.removeEventListener('mousedown', away, true);
      window.removeEventListener('scroll', away, true);
      window.removeEventListener('keydown', key);
      window.removeEventListener('blur', onClose);
      window.removeEventListener('resize', onClose);
    };
  }, [onClose]);
  return createPortal(
    <div ref={box} className="ctx" role="menu" style={{ left: pos.x, top: pos.y }} onContextMenu={(e) => e.preventDefault()}>
      <Items items={items} onClose={onClose} />
      {footer}
    </div>,
    document.body,
  );
}

function Items({ items, onClose }: { items: MenuItem[]; onClose: () => void }) {
  const [openSub, setOpenSub] = useState<number | null>(null);
  return (
    <>
      {items.map((it, i) => {
        if (it.kind === 'sep') return <div key={i} className="ctx-sep" />;
        if (it.kind === 'head') return <div key={i} className="ctx-head">{it.label}</div>;
        if (it.kind === 'sub')
          return <Sub key={i} item={it} open={openSub === i} onOpen={() => setOpenSub(i)} onClose={onClose} />;
        return (
          <button
            key={i}
            type="button"
            role={it.checked !== undefined ? 'menuitemradio' : 'menuitem'}
            aria-checked={it.checked}
            disabled={it.disabled}
            className={`ctx-item${it.danger ? ' danger' : ''}`}
            onMouseEnter={() => setOpenSub(null)}
            onClick={() => {
              onClose();
              it.run();
            }}
          >
            <span className="ctx-icon">{it.checked ? '✓' : it.icon}</span>
            <span className="ctx-label">{it.label}</span>
            {it.hint && <span className="ctx-hint">{it.hint}</span>}
          </button>
        );
      })}
    </>
  );
}

function Sub({ item, open, onOpen, onClose }: { item: Extract<MenuItem, { kind: 'sub' }>; open: boolean; onOpen: () => void; onClose: () => void }) {
  const row = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [side, setSide] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    if (!open || !row.current || !panel.current) return setSide(null);
    const r = row.current.getBoundingClientRect();
    const p = panel.current.getBoundingClientRect();
    // To the right of the menu, or the left when there's no room; kept on screen vertically.
    const left = r.right + p.width + 4 <= window.innerWidth ? r.width + 2 : -p.width - 2;
    const top = Math.min(-5, window.innerHeight - 8 - r.top - p.height);
    setSide({ left, top });
  }, [open]);
  return (
    <div ref={row} className={`ctx-sub${open ? ' open' : ''}`} onMouseEnter={onOpen}>
      <button type="button" className="ctx-item" aria-haspopup="menu" aria-expanded={open} onClick={onOpen}>
        <span className="ctx-icon">{item.icon}</span>
        <span className="ctx-label">{item.label}</span>
        <span className="ctx-hint">›</span>
      </button>
      {open && (
        <div ref={panel} className="ctx ctx-panel" role="menu" style={side ? { left: side.left, top: side.top } : { visibility: 'hidden' }}>
          <div className="ctx-scroll">
            <Items items={item.items} onClose={onClose} />
          </div>
          {item.footer}
        </div>
      )}
    </div>
  );
}
