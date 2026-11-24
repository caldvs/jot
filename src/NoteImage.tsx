/**
 * Pictures in notes: saving pasted or dropped images into the Jot folder's attachments/,
 * and showing one in a note (click to see it large, over the window).
 */
import { useEffect, useState } from 'react';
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

/** An image shown large over the whole window. Click anywhere or press Escape to close. */
function Lightbox({ url, alt, onClose }: { url: string; alt: string; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.preventDefault(), onClose());
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="lightbox" role="dialog" aria-label={alt || 'Image'} onClick={onClose}>
      <img src={url} alt={alt} draggable={false} />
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
