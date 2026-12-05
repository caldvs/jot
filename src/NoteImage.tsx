/**
 * Pictures in notes: saving pasted or dropped images into the Jot folder's attachments/,
 * and showing one in a note (click to see it large, over the window).
 */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { folder } from './folder';
import { slugTag } from './store';

/** A line that is only an image: `![alt](attachments/photo.png)`. */
export const IMAGE_LINE = /^\s*!\[([^\]]*)\]\(<?([^)>]+?)>?\)\s*$/;
/** Image markdown anywhere in text, for previews and word counts. */
export const IMAGE_MD = /!\[[^\]]*\]\([^)]*\)/g;

export const IMAGE_EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/heic': 'heic', 'image/svg+xml': 'svg' };
export const imageFiles = (list: FileList | DataTransferItemList | null | undefined) =>
  [...(list ?? [])].map((x) => (x instanceof File ? x : x.kind === 'file' ? x.getAsFile() : null)).filter((f): f is File => !!f && f.type in IMAGE_EXT);

/** Saves image files into attachments/ and returns their markdown lines. */
export async function saveImages(files: File[], prefix: string) {
  const f = folder;
  if (!f) return [];
  const d = new Date();
  const when = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}${String(d.getSeconds()).padStart(2, '0')}`;
  return Promise.all(
    files.map(async (file, i) => {
      const path = `attachments/${slugTag(prefix) || 'image'}-${when}${files.length > 1 ? `-${i + 1}` : ''}.${IMAGE_EXT[file.type]}`;
      const bytes = new Uint8Array(await file.arrayBuffer());
      let bin = '';
      for (let j = 0; j < bytes.length; j += 0x8000) bin += String.fromCharCode(...bytes.subarray(j, j + 0x8000));
      await f.saveImage(path, btoa(bin));
      return `![](${encodeURI(path)})`;
    }),
  );
}

const imageUrls = new Map<string, Promise<string>>();

/** An image shown large over the whole window. Click the picture to zoom in where you clicked (to its full size, or
 * at least twice as big) and click again to zoom back out; a trackpad pinch (or ⌘ and the scroll wheel) zooms too.
 * Scroll or drag to move round a zoomed picture. Click outside the picture or press Escape to close. */
function Lightbox({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  // How far it's zoomed and moved. A ref as well as state, so gesture events in a row build on each other.
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const live = useRef(view);
  const put = (v: { s: number; x: number; y: number }) => {
    // Zoomed out all the way, it goes back to the middle.
    const next = v.s <= 1.001 ? { s: 1, x: 0, y: 0 } : v;
    live.current = next;
    setView(next);
  };
  /** Zooms to scale `s`, keeping the point under (px, py) where it is. */
  const zoomTo = (s: number, px: number, py: number) => {
    const v = live.current;
    const next = Math.min(8, Math.max(1, s));
    const r = box.current!.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const k = next / v.s;
    put({ s: next, x: px - cx - k * (px - cx - v.x), y: py - cy - k * (py - cy - v.y) });
  };
  const dragged = useRef(false);
  // A click zooms with a short glide; a pinch or a drag follows the fingers straight away.
  const [glide, setGlide] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    const el = box.current!;
    // Chrome and the browser send a pinch as a wheel event with ctrlKey; scrolling otherwise moves a zoomed picture.
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      setGlide(false);
      if (e.ctrlKey || e.metaKey) return zoomTo(live.current.s * Math.exp(-e.deltaY * 0.01), e.clientX, e.clientY);
      const v = live.current;
      if (v.s > 1) put({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY });
    };
    // Safari and the Mac app (WebKit) send a pinch as gesture events with a running scale.
    let start = 1;
    let at = { x: 0, y: 0 };
    type Gesture = Event & { scale: number; clientX: number; clientY: number };
    const onStart = (e: Event) => {
      e.preventDefault();
      setGlide(false);
      start = live.current.s;
      at = { x: (e as Gesture).clientX, y: (e as Gesture).clientY };
    };
    const onChange = (e: Event) => {
      e.preventDefault();
      zoomTo(start * (e as Gesture).scale, at.x, at.y);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onStart);
    el.addEventListener('gesturechange', onChange);
    el.addEventListener('gestureend', onChange);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onStart);
      el.removeEventListener('gesturechange', onChange);
      el.removeEventListener('gestureend', onChange);
    };
    // zoomTo and put only use refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Dragging a zoomed picture moves it. */
  const onPointerDown = (e: React.PointerEvent) => {
    dragged.current = false;
    if (live.current.s <= 1 || e.button !== 0) return;
    const start = { px: e.clientX, py: e.clientY, ...live.current };
    const move = (m: PointerEvent) => {
      const dx = m.clientX - start.px;
      const dy = m.clientY - start.py;
      if (Math.abs(dx) + Math.abs(dy) > 3) {
        dragged.current = true;
        setGlide(false);
      }
      put({ s: start.s, x: start.x + dx, y: start.y + dy });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const zoomed = view.s > 1;
  return createPortal(
    <div
      ref={box}
      className={`lightbox${zoomed ? ' zoomed' : ''}${glide ? ' glide' : ''}`}
      role="dialog"
      aria-label={alt || 'Image'}
      onPointerDown={onPointerDown}
      onClick={(e) => {
        if (dragged.current) return;
        if (e.target !== img.current) return onClose();
        setGlide(true);
        if (zoomed) return put({ s: 1, x: 0, y: 0 });
        const i = img.current!;
        zoomTo(Math.max(2, i.naturalWidth / i.getBoundingClientRect().width), e.clientX, e.clientY);
      }}
    >
      <img ref={img} src={url} alt={alt} draggable={false} onTransitionEnd={() => setGlide(false)} style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }} />
    </div>,
    document.body,
  );
}

/** One picture in a note. Click to see it large, over the window. */
/** An image's URL to show: web images as they are, the folder's own read once and kept. */
function useImageUrl(src: string): { url: string | null; failed: boolean; setFailed: (f: boolean) => void } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const local = !/^[a-z]+:/i.test(src);
  useEffect(() => {
    if (!local) return setUrl(src);
    if (!folder) return setFailed(true);
    if (!imageUrls.has(src)) imageUrls.set(src, folder.imageUrl(src));
    let live = true;
    imageUrls
      .get(src)!
      .then((u) => live && setUrl(u))
      .catch(() => {
        imageUrls.delete(src);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [src, local]);
  return { url, failed, setFailed };
}

/** The first picture in some note text, if any: `attachments/x.png`. */
export function firstImage(text: string): string | null {
  for (const line of text.split('\n')) {
    const m = IMAGE_LINE.exec(line);
    if (m) {
      try {
        return decodeURI(m[2]);
      } catch {
        return m[2];
      }
    }
  }
  return null;
}

/** A small preview of a note's first picture, for the notes list. */
export function NoteThumb({ src }: { src: string }) {
  const { url, failed, setFailed } = useImageUrl(src);
  if (failed) return null;
  return <span className="note-card-thumb">{url && <img src={url} alt="" draggable={false} onError={() => setFailed(true)} />}</span>;
}

export function NoteImage({ src, alt, onRemove }: { src: string; alt: string; onRemove: () => void }) {
  const { url, failed, setFailed } = useImageUrl(src);
  const [big, setBig] = useState(false);
  const name = src.split('/').pop();
  return (
    <figure className="note-image">
      {failed ? (
        <div className="note-image-missing">Image not found: {name}</div>
      ) : url ? (
        <img src={url} alt={alt || name} title="Click to enlarge" onClick={() => setBig(true)} onError={() => setFailed(true)} draggable={false} />
      ) : (
        <div className="note-image-loading" />
      )}
      {big && url && <Lightbox url={url} alt={alt || name || ''} onClose={() => setBig(false)} />}
      <button type="button" className="note-image-remove" title="Remove image from the note (the file stays in attachments/)" onClick={onRemove}>
        ×
      </button>
    </figure>
  );
}
