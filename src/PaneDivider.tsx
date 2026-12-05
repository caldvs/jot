import { useState, type MouseEvent } from 'react';
import { LIST, SIDE, SIDE_DEF, layout, maxList, useLayout } from './layout';

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

/**
 * The line between two panes: drag it to resize, double-click to put the pane back to its usual width.
 * Dragging the sidebar well past its narrowest folds it to the rail; dragging back out unfolds it.
 */
export function PaneDivider({ kind }: { kind: 'side' | 'list' }) {
  const f = useLayout();
  const [shown, setShown] = useState<string | null>(null);

  const onMouseDown = (e: MouseEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    const start = kind === 'side' ? f.side : f.list;
    const listMax = maxList(f);
    document.body.classList.add('pane-resizing');
    const move = (ev: globalThis.MouseEvent) => {
      const w = start + ev.clientX - x0;
      if (kind === 'list') {
        const list = clamp(w, LIST.min, listMax);
        layout.set({ list });
        setShown(`${Math.round(list)} px`);
      } else if (w < SIDE.min - 40) {
        layout.set({ rail: true });
        setShown('Minimised');
      } else {
        const side = clamp(w, SIDE.min, SIDE.max);
        layout.set({ rail: false, side });
        setShown(`${Math.round(side)} px`);
      }
    };
    const up = () => {
      document.body.classList.remove('pane-resizing');
      setShown(null);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };

  const reset = () => layout.set(kind === 'side' ? { rail: false, side: SIDE_DEF[layout.get().mode] } : { list: LIST.def });

  return (
    <div
      className={`pane-divider ${kind}${shown ? ' active' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={kind === 'side' ? 'Resize sidebar' : 'Resize list'}
      title="Drag to resize · double-click to reset"
      onMouseDown={onMouseDown}
      onDoubleClick={reset}
    >
      {shown && <span className="pane-w">{shown}</span>}
    </div>
  );
}
