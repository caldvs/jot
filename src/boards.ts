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

/** A new board, maybe attached to a meeting entry or note (`owner`, its id). Unnamed: see boardName. */
export function newBoard(d: Data, owner?: string): { data: Data; id: string } {
  const now = Date.now();
  const b: Board = { id: uid(), title: '', createdAt: now, updatedAt: now, scene: EMPTY_SCENE, ...(owner ? { for: owner } : {}) };
  return { data: { ...d, boards: [...(d.boards ?? []), b] }, id: b.id };
}

/**
 * Whether a board still has no name of its own: none given, the "Whiteboard" a file gets when it has none, or (from
 * before) just the name of the meeting it's attached to, with its date. Those show their first text instead.
 */
export function unnamed(d: Data, b: Board): boolean {
  const t = b.title.trim();
  if (!t || /^whiteboard(?: \d+)?$/i.test(t)) return true;
  const meeting = boardOwner(d, b)?.note.title.trim();
  if (!meeting || !t.toLowerCase().startsWith(meeting.toLowerCase())) return false;
  return /^(?: \d{1,2} [a-z]{3,4})?(?: \d+)?$/i.test(t.slice(meeting.length));
}

/** The first words written on a board (top-most text first), if any. */
function firstText(scene: string): string {
  try {
    const els = (JSON.parse(scene).elements ?? []) as { type: string; text?: string; y: number; x: number; isDeleted?: boolean }[];
    const t = els.filter((e) => e.type === 'text' && !e.isDeleted && e.text?.trim()).sort((a, b) => a.y - b.y || a.x - b.x)[0];
    const line = t?.text?.split('\n').find((l) => l.trim())?.trim() ?? '';
    return line.length > 60 ? `${line.slice(0, 59)}…` : line;
  } catch {
    return '';
  }
}

/** What a board is called: its own name, else the first thing written on it, else "Whiteboard". Where it's attached shows separately. */
export const boardName = (d: Data, b: Board) => (unnamed(d, b) ? firstText(b.scene) || 'Whiteboard' : b.title.trim());

/** Go to Whiteboards with this board open (App.tsx listens). */
export const showBoard = (id: string) => window.dispatchEvent(new CustomEvent('jot:show-board', { detail: id }));
/** The board to open when Whiteboards next shows, if one was asked for. */
export const wanted = { id: null as string | null };
