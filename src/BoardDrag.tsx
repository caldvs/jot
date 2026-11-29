/**
 * A whiteboard's name, which you can drag out of Jot: dropped on a Teams message (or Finder, Mail…) it arrives as a
 * PNG picture of the board. The picture is drawn when the pointer comes near, so it's ready by the time you drag.
 */
import { useRef, type ReactNode } from 'react';
import { startDrag } from '@crabnebula/tauri-plugin-drag';
import { boardFile, canDragOut } from './boardImage';
import type { Board } from './store';

export function BoardDrag({ board, name, className, children }: { board: Board; name: string; className?: string; children: ReactNode }) {
  /** The file drawn for this version of the board. */
  const ready = useRef<{ scene: string; path: Promise<string | null> } | null>(null);
  const prepare = () => {
    if (ready.current?.scene !== board.scene + name) ready.current = { scene: board.scene + name, path: boardFile(board, name).catch(() => null) };
    return ready.current.path;
  };
  if (!canDragOut) return <span className={className}>{children}</span>;
  return (
    <span
      className={`${className ?? ''} board-drag`}
      draggable
      title="Drag into Teams, Mail or Finder as a picture"
      onPointerEnter={prepare}
      onDragStart={(e) => {
        e.preventDefault();
        void prepare().then((path) => {
          if (path) void startDrag({ item: [path], icon: path });
        });
      }}
    >
      {children}
    </span>
  );
}
