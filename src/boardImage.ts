/**
 * A whiteboard as a PNG picture, for dragging out of Jot into Teams, Mail or Finder (see BoardDrag.tsx).
 * Excalidraw is big, so it's loaded only when a picture is wanted.
 */
import type { Board } from './store';

/** The picture as a data: URL, and its width in points (it's drawn at twice that, for a Retina screen). */
export type BoardPicture = { url: string; width: number };

type Internals = { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> };
const tauri = (window as unknown as { __TAURI_INTERNALS__?: Internals }).__TAURI_INTERNALS__;
/** Dragging a board out needs the Mac app (it writes the file); in a browser there's nothing to drag. */
export const canDragOut = !!tauri;

/** The board's picture as a PNG file on disk, for dragging out of Jot; its path, or null if it couldn't be drawn. */
export async function boardFile(b: Board, name: string): Promise<string | null> {
  if (!tauri) return null;
  const p = await boardPicture(b);
  if (!p) return null;
  return (await tauri.invoke('drag_file', { name, data: p.url.slice(p.url.indexOf(',') + 1) })) as string;
}

/** The board drawn as a PNG, or null if there's nothing on it or it couldn't be drawn. */
export async function boardPicture(b: Board): Promise<BoardPicture | null> {
  try {
    // The hand-drawn fonts come with Jot (as in BoardCanvas.tsx), not from a CDN.
    (window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = `${location.origin}/excalidraw/`;
    const { exportToBlob, restoreElements } = await import('@excalidraw/excalidraw');
    const scene = JSON.parse(b.scene);
    const elements = restoreElements(scene.elements ?? [], null).filter((e) => !e.isDeleted);
    if (!elements.length) return null;
    const scale = 2; // sharp on a Retina screen; shown at half that size
    const blob = await exportToBlob({
      elements,
      appState: { ...(scene.appState ?? {}), exportBackground: true, viewBackgroundColor: scene.appState?.viewBackgroundColor ?? '#ffffff' },
      files: scene.files ?? {},
      mimeType: 'image/png',
      exportPadding: 16,
      getDimensions: (width: number, height: number) => ({ width: width * scale, height: height * scale, scale }),
    });
    const url = await new Promise<string>((done, fail) => {
      const r = new FileReader();
      r.onload = () => done(String(r.result));
      r.onerror = fail;
      r.readAsDataURL(blob);
    });
    const { width } = await createImageBitmap(blob);
    return { url, width: Math.round(width / scale) };
  } catch {
    return null;
  }
}
