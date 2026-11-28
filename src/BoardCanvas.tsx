/**
 * One whiteboard's canvas: Excalidraw itself (its tools on 1–9 and 0, as on excalidraw.com). What's drawn saves
 * a moment after you stop, as Excalidraw's own JSON (Board.scene); a change from elsewhere (the file edited on
 * another Mac) is shown as it comes in. Loaded only when a board is opened: it's big.
 */
import { useEffect, useMemo, useRef, type MutableRefObject } from 'react';
import { Excalidraw, MainMenu, getSceneVersion, restoreElements, serializeAsJSON } from '@excalidraw/excalidraw';
import type { ExcalidrawImperativeAPI, BinaryFiles } from '@excalidraw/excalidraw/types';
import '@excalidraw/excalidraw/index.css';

// The hand-drawn fonts come with Jot (vite.config.ts), not from a CDN.
(window as unknown as { EXCALIDRAW_ASSET_PATH?: string }).EXCALIDRAW_ASSET_PATH = `${location.origin}/excalidraw/`;

type Parsed = { elements: unknown[]; appState: Record<string, unknown>; files: BinaryFiles };
function parse(scene: string): Parsed {
  try {
    const j = JSON.parse(scene);
    return { elements: Array.isArray(j.elements) ? j.elements : [], appState: j.appState ?? {}, files: j.files ?? {} };
  } catch {
    return { elements: [], appState: {}, files: {} };
  }
}

/** `flushRef`: set to a function that saves what's just been drawn now, rather than in a moment. */
export default function BoardCanvas({ scene, name, onSave, flushRef }: { scene: string; name: string; onSave: (scene: string) => void; flushRef?: MutableRefObject<(() => void) | null> }) {
  const initial = useMemo(() => parse(scene), []); // eslint-disable-line react-hooks/exhaustive-deps -- once per board (keyed by its id)
  const api = useRef<ExcalidrawImperativeAPI | null>(null);
  /** What's saved (or came in), so the same scene isn't saved again. */
  const last = useRef(scene.trim());
  /** A quick fingerprint of what's drawn, so moving the pointer doesn't rebuild the JSON. */
  const seen = useRef('');
  const pending = useRef<string | null>(null);
  const timer = useRef<number>();
  const save = useRef(onSave);
  save.current = onSave;

  const flush = () => {
    window.clearTimeout(timer.current);
    const json = pending.current;
    pending.current = null;
    if (json !== null && json !== last.current) {
      last.current = json;
      save.current(json);
    }
  };
  // Leaving the board with a save still waiting: save it now.
  useEffect(() => () => flush(), []);
  if (flushRef) flushRef.current = flush;

  // Changed elsewhere while open: show it (unless it's what we just saved coming back).
  useEffect(() => {
    const s = scene.trim();
    if (s === last.current || !api.current) return;
    last.current = s;
    const p = parse(s);
    const files = Object.values(p.files);
    if (files.length) api.current.addFiles(files);
    api.current.updateScene({ elements: restoreElements(p.elements as never, null), appState: p.appState as never });
  }, [scene]);

  // Excalidraw centres the drawing on the size its box has when it first draws, which in a meeting (the board under a
  // day's notes) is before the box has its final size: the drawing landed off to one side, partly cut off. So while
  // the box settles, and until you touch the board, centre it again on the box's real size, zooming out if it doesn't fit.
  const box = useRef<HTMLDivElement>(null);
  const touched = useRef(false);
  const centre = () => {
    const a = api.current;
    const el = box.current;
    if (!a || !el || touched.current) return;
    a.refresh();
    const drawn = a.getSceneElements();
    if (!drawn.length) return;
    const xs = drawn.flatMap((e) => [e.x, e.x + e.width]);
    const ys = drawn.flatMap((e) => [e.y, e.y + e.height]);
    const { width, height } = el.getBoundingClientRect();
    const zoom = a.getAppState().zoom.value;
    const tooBig = (Math.max(...xs) - Math.min(...xs)) * zoom > width * 0.9 || (Math.max(...ys) - Math.min(...ys)) * zoom > (height - 140) * 0.9;
    a.scrollToContent(undefined, tooBig ? { fitToViewport: true, viewportZoomFactor: 0.8 } : {});
  };
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let frame = 0;
    const soon = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(centre);
    };
    const watch = new ResizeObserver(soon);
    watch.observe(el);
    const stop = window.setTimeout(() => watch.disconnect(), 2000);
    const touch = () => (touched.current = true);
    el.addEventListener('pointerdown', touch, true);
    el.addEventListener('wheel', touch, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.clearTimeout(stop);
      watch.disconnect();
      el.removeEventListener('pointerdown', touch, true);
      el.removeEventListener('wheel', touch, true);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- once per board

  return (
    <div className="board-canvas" ref={box}>
      <Excalidraw
        excalidrawAPI={(a) => {
          api.current = a;
          requestAnimationFrame(() => requestAnimationFrame(centre));
        }}
        initialData={{ elements: initial.elements as never, appState: initial.appState as never, files: initial.files, scrollToContent: true }}
        theme="light"
        name={name}
        UIOptions={{ canvasActions: { loadScene: false, saveToActiveFile: false, toggleTheme: false } }}
        onChange={(elements, appState, files) => {
          const print = `${getSceneVersion(elements)}|${Object.keys(files).length}|${appState.viewBackgroundColor}|${appState.gridModeEnabled}`;
          if (print === seen.current) return;
          seen.current = print;
          const json = serializeAsJSON(elements, appState, files, 'local').trim();
          if (json === last.current) return;
          pending.current = json;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(flush, 500);
        }}
      >
        <MainMenu>
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SearchMenu />
          <MainMenu.DefaultItems.Help />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
      </Excalidraw>
    </div>
  );
}
