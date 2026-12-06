/**
 * A link to a file on this Mac, drawn in a note (see fileLinks.ts for what counts as one). In a sentence it's a small
 * chip: the file's icon and name. On a line of its own it's a card with a Quick Look picture of the file (a PDF's
 * first page), its kind, size and folder. Clicking either opens the file in its own app; ⌥-click, or the button on
 * the card, shows it in Finder. A file that isn't there any more shows greyed out, saying so.
 * Putting the cursor beside it (arrow keys) shows the link as typed, to edit.
 */
import { Facet } from '@codemirror/state';
import { WidgetType } from '@codemirror/view';
import { baseName, fileKind, type FileKind } from './fileLinks';
import { folder, type FileInfo } from './folder';

/** The note's own folder inside the Jot folder ("pages/Property"), for links relative to its file. */
export const fileDirFacet = Facet.define<string, string>({ combine: (v) => v[0] ?? 'pages' });

const COLOURS: Record<FileKind, string> = {
  pdf: '#e0453a',
  doc: '#2f6fde',
  sheet: '#1f9d55',
  slides: '#e8820c',
  text: '#6e6e73',
  image: '#8e5bd6',
  audio: '#d6457a',
  video: '#5856d6',
  archive: '#8a6d3b',
  folder: '#3d8fe8',
  file: '#8e8e93',
};
const LABELS: Record<FileKind, string> = {
  pdf: 'PDF',
  doc: 'Document',
  sheet: 'Spreadsheet',
  slides: 'Presentation',
  text: 'Text',
  image: 'Picture',
  audio: 'Sound',
  video: 'Video',
  archive: 'Zip archive',
  folder: 'Folder',
  file: 'File',
};
/** Up to four letters on the page icon. */
const TAGS: Partial<Record<FileKind, string>> = { pdf: 'PDF', doc: 'DOC', sheet: 'XLS', slides: 'PPT', text: 'TXT', archive: 'ZIP' };

/** A page with a turned corner (a folder for a folder), in the kind's colour, as an SVG string. */
export function fileIcon(kind: FileKind, size: number) {
  const c = COLOURS[kind];
  if (kind === 'folder')
    return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true"><path d="M2 5.5A1.5 1.5 0 0 1 3.5 4h4l1.6 1.6h7.4A1.5 1.5 0 0 1 18 7.1v7.4a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 14.5Z" fill="${c}"/><path d="M2 8h16v6.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 2 14.5Z" fill="#fff" fill-opacity=".22"/></svg>`;
  const tag = TAGS[kind];
  return `<svg viewBox="0 0 20 20" width="${size}" height="${size}" aria-hidden="true"><path d="M5 1.5h6.5L16 6v11a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 4 17V3A1.5 1.5 0 0 1 5.5 1.5Z" fill="#fff" stroke="#c7c7cc"/><path d="M11.5 1.5V5a1 1 0 0 0 1 1H16" fill="#f2f2f7" stroke="#c7c7cc"/>${
    tag ? `<rect x="2" y="10" width="13" height="6" rx="1.2" fill="${c}"/><text x="8.5" y="14.6" text-anchor="middle" font-size="4.6" font-weight="700" font-family="-apple-system,system-ui,sans-serif" fill="#fff">${tag}</text>` : `<rect x="6.5" y="9" width="7" height="1.4" rx=".7" fill="${c}"/><rect x="6.5" y="12" width="5" height="1.4" rx=".7" fill="${c}"/>`
  }</svg>`;
}

export const fileSize = (n: number) =>
  n < 1000 ? `${n} bytes` : n < 1e6 ? `${Math.round(n / 1e3)} KB` : n < 1e9 ? `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`;

// What's known about each file, for a little while (the folder may change under us).
const infos = new Map<string, { at: number; info: Promise<FileInfo | null> }>();
export function infoFor(path: string): Promise<FileInfo | null> {
  const hit = infos.get(path);
  if (hit && Date.now() - hit.at < 10_000) return hit.info;
  const info = folder ? folder.fileInfo(path).catch(() => null) : Promise.resolve(null);
  infos.set(path, { at: Date.now(), info });
  return info;
}
const previews = new Map<string, Promise<string | null>>();
const previewFor = (path: string, modified: number) => {
  const key = `${path}@${modified}`;
  if (!previews.has(key)) previews.set(key, folder ? folder.filePreview(path, 240).catch(() => null) : Promise.resolve(null));
  return previews.get(key)!;
};

/** Kinds Quick Look draws a useful picture of. */
const PREVIEWS = new Set<FileKind>(['pdf', 'doc', 'sheet', 'slides', 'image', 'text', 'video']);

/** The folder a file is in, short: the last two folders. */
const whereIs = (full: string) => full.split('/').slice(-3, -1).join('/');

export function openFile(path: string, reveal = false) {
  if (!folder) return;
  void (reveal ? folder.revealFile(path) : folder.openFile(path)).catch((e) => console.warn(String(e)));
}

/** Builds the chip or card; also used by the component gallery. */
export function fileElement(name: string, path: string, card: boolean) {
  const kind = fileKind(path);
  const el = document.createElement('span');
  el.className = card ? 'md-file card' : 'md-file';
  el.dataset.file = path;
  el.setAttribute('role', 'link');
  el.title = `${path}\nClick to open · ⌥-click to show in Finder`;
  const icon = document.createElement('span');
  icon.className = 'md-file-icon';
  icon.innerHTML = fileIcon(kind, card ? 30 : 15);
  const label = document.createElement('span');
  label.className = 'md-file-name';
  label.textContent = name.trim() || baseName(path);
  if (!card) {
    el.append(icon, label);
  } else {
    const text = document.createElement('span');
    text.className = 'md-file-text';
    const detail = document.createElement('span');
    detail.className = 'md-file-detail';
    detail.textContent = LABELS[kind];
    text.append(label, detail);
    const finder = document.createElement('button');
    finder.type = 'button';
    finder.className = 'md-file-finder';
    finder.textContent = 'Show in Finder';
    finder.dataset.reveal = '';
    el.append(icon, text, finder);
    void infoFor(path).then((info) => {
      if (!info?.exists) return;
      detail.textContent = [LABELS[kind], info.dir ? '' : fileSize(info.size), whereIs(info.path)].filter(Boolean).join(' · ');
      el.title = `${info.path}\nClick to open · ⌥-click to show in Finder`;
      if (!PREVIEWS.has(kind)) return;
      void previewFor(path, info.modified).then((url) => {
        if (!url) return;
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        img.onload = () => {
          icon.replaceChildren(img);
          icon.classList.add('thumb');
        };
      });
    });
  }
  void infoFor(path).then((info) => {
    if (info && !info.exists) {
      el.classList.add('missing');
      el.title = `Can't find ${info.path}\nIt may have been moved or renamed.`;
      const d = el.querySelector('.md-file-detail');
      if (d) d.textContent = "Can't find this file. It may have been moved or renamed.";
    }
  });
  el.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    // Opening doesn't move the cursor into the text.
    e.preventDefault();
  });
  el.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (el.classList.contains('missing') && !(e.target as HTMLElement).closest('[data-reveal]')) return;
    openFile(path, e.altKey || !!(e.target as HTMLElement).closest('[data-reveal]'));
  });
  return el;
}

export class FileWidget extends WidgetType {
  constructor(
    readonly name: string,
    readonly path: string,
    /** On a line of its own: a card with a picture of the file. */
    readonly card: boolean,
  ) {
    super();
  }
  eq(o: FileWidget) {
    return o.name === this.name && o.path === this.path && o.card === this.card;
  }
  toDOM() {
    return fileElement(this.name, this.path, this.card);
  }
  ignoreEvent() {
    return true;
  }
}
