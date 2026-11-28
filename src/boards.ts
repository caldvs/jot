/** Whiteboards (see Board in store.ts): making one, finding what it's attached to, and opening it from anywhere. */
import { uid, type Board, type Data, type Note } from './store';

/** An empty Excalidraw scene, as Excalidraw writes one. */
export const EMPTY_SCENE = JSON.stringify({ type: 'excalidraw', version: 2, source: 'jot', elements: [], appState: { gridSize: 20, viewBackgroundColor: '#ffffff' }, files: {} }, null, 2);

/** The meeting (or one-off note) a board is attached to, and the entry's date if it's on a meeting day. */
export const boardOwner = (d: Data, b: Board) => ownerOf(d, b.for);

/** The meeting (or one-off note) a meeting entry's or note's id belongs to, and the entry's date if it's an entry. */
export function ownerOf(d: Data, id: string | undefined): { note: Note; date?: string } | null {
  if (!id) return null;
  for (const n of d.notes) {
    if (n.id === id) return { note: n };
    const e = n.entries?.find((x) => x.id === id);
    if (e) return { note: n, date: e.date };
  }
  return null;
}

/** A new board, maybe attached to a meeting entry or note (`owner`, its id), named after it. */
export function newBoard(d: Data, owner?: string): { data: Data; id: string } {
  const now = Date.now();
  const b: Board = { id: uid(), title: '', createdAt: now, updatedAt: now, scene: EMPTY_SCENE, ...(owner ? { for: owner } : {}) };
  const at = boardOwner(d, b);
  if (at) {
    const day = at.date ? ` ${new Date(`${at.date}T12:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : '';
    b.title = `${at.note.title.trim() || 'Meeting'}${day}`;
  }
  const taken = new Set((d.boards ?? []).map((x) => x.title.toLowerCase()));
  const base = b.title || 'Whiteboard';
  b.title = base;
  for (let i = 2; taken.has(b.title.toLowerCase()); i++) b.title = `${base} ${i}`;
  return { data: { ...d, boards: [...(d.boards ?? []), b] }, id: b.id };
}

/** Go to Whiteboards with this board open (App.tsx listens). */
export const showBoard = (id: string) => window.dispatchEvent(new CustomEvent('jot:show-board', { detail: id }));
/** The board to open when Whiteboards next shows, if one was asked for. */
export const wanted = { id: null as string | null };
