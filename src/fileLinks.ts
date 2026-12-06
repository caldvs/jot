/**
 * Links to files on this Mac (a PDF, a Word document, a spreadsheet…) written in a note as `[name](address)`.
 * The editor draws them as a file chip that opens the file in its own app (see fileView.ts).
 *
 * The address can be:
 *   ~/Documents/Property/offer.pdf          from your home folder: what Jot writes, as it doesn't break if the note moves
 *   /Volumes/Drive/offer.pdf                 a full path (also file:///…)
 *   attachments/offer.pdf                    a file Jot keeps itself, in the Jot folder (format.ts keeps these right)
 *   ../../../../Property/offer.pdf           relative to the note's own file, as other markdown apps write them
 * An address with spaces is written in angle brackets: `[offer.pdf](<~/My files/offer.pdf>)`.
 *
 * Nothing here touches the disk: it reads and writes the text, and works out the path to ask the folder for.
 */
import { fileName } from './format';
import { TOP } from './folders';
import type { Collection, Note } from './store';

/** `[text](address)` or `[text](<address with spaces>)`, not a picture (`![…]`). */
export const LINK_RE = /(^|[^!\\])\[([^\]\n]+)\]\((<[^<>\n]+>|[^()\s<>]+)\)/g;

/** Kinds of file, for the chip's icon and colour. */
export type FileKind = 'pdf' | 'doc' | 'sheet' | 'slides' | 'text' | 'image' | 'audio' | 'video' | 'archive' | 'folder' | 'file';

const KINDS: [FileKind, string[]][] = [
  ['pdf', ['pdf']],
  ['doc', ['doc', 'docx', 'pages', 'odt', 'rtf', 'rtfd']],
  ['sheet', ['xls', 'xlsx', 'numbers', 'ods', 'csv', 'tsv']],
  ['slides', ['ppt', 'pptx', 'key', 'odp']],
  ['text', ['txt', 'json', 'xml', 'yaml', 'yml', 'log']],
  ['image', ['png', 'jpg', 'jpeg', 'gif', 'webp', 'heic', 'tif', 'tiff', 'svg']],
  ['audio', ['mp3', 'm4a', 'wav', 'aiff', 'aac']],
  ['video', ['mov', 'mp4', 'm4v']],
  ['archive', ['zip']],
];
/** Every kind of file Jot will open from a note. Apps, scripts and installers never are (the Mac app checks this too). */
export const OPENABLE = new Set(KINDS.flatMap(([, exts]) => exts));

const extOf = (name: string) => /\.([a-z0-9]{1,8})$/i.exec(name)?.[1].toLowerCase() ?? '';

export function fileKind(path: string): FileKind {
  const ext = extOf(path.replace(/\/+$/, ''));
  if (!ext) return 'folder';
  return KINDS.find(([, exts]) => exts.includes(ext))?.[0] ?? 'file';
}

/** The last part of a path, without the folders. */
export const baseName = (path: string) => path.replace(/\/+$/, '').split('/').pop() ?? path;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Is this link's address a file on this Mac? Web and mail addresses aren't, nor links to other notes (.md) or to
 * a place in the note (#…). A relative address counts when it names a file Jot can open, or goes up out of the
 * note's folder (a folder link such as `../../Finance/Banking`).
 */
export function isFileAddress(address: string) {
  const a = address.replace(/^<|>$/g, '').trim();
  if (!a || a.startsWith('#')) return false;
  if (/^file:\/\//i.test(a)) return true;
  if (/^[a-z][a-z0-9+.-]*:/i.test(a)) return false;
  const ext = extOf(a.split(/[?#]/)[0]);
  if (ext === 'md' || ext === 'markdown') return false;
  if (a.startsWith('~/') || a.startsWith('/')) return true;
  return OPENABLE.has(ext) || (!ext && a.startsWith('../'));
}

export type FileLink = {
  /** Where the link starts and ends in the text (the whole `[name](address)`). */
  from: number;
  to: number;
  name: string;
  /** The address as written, without angle brackets. */
  address: string;
};

/** The file links in a piece of text. */
export function fileLinks(text: string): FileLink[] {
  const out: FileLink[] = [];
  for (const m of text.matchAll(LINK_RE)) {
    const address = m[3].replace(/^<|>$/g, '');
    if (!isFileAddress(address)) continue;
    const from = m.index! + m[1].length;
    out.push({ from, to: m.index! + m[0].length, name: m[2], address });
  }
  return out;
}

/** Folds "." and ".." out of a /-separated path; ".." that would go above the start are kept in front. */
export function normalise(path: string) {
  const abs = path.startsWith('/');
  const out: string[] = [];
  for (const part of path.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop();
    else if (part === '..' && abs) continue;
    else out.push(part);
  }
  return (abs ? '/' : '') + out.join('/');
}

/**
 * The path to ask the folder for: `~/…` or `/…` as they are, else relative to the Jot folder (which may start
 * with `../` for a file beside it). `noteDir` is the note's own folder inside the Jot folder ("pages/Property").
 */
export function filePath(address: string, noteDir: string) {
  let a = address.replace(/^<|>$/g, '').trim();
  if (/^file:\/\//i.test(a)) return normalise(decode(a.replace(/^file:\/\/(localhost)?/i, '')));
  if (a.startsWith('~/')) return `~/${normalise(a.slice(2))}`;
  a = /%[0-9a-f]{2}/i.test(a) ? decode(a) : a;
  if (a.startsWith('/')) return normalise(a);
  // Pictures and files Jot keeps are written from the Jot folder in its data (see format.ts).
  if (a.startsWith('attachments/')) return normalise(a);
  return normalise(`${noteDir}/${a}`);
}

/** A link to a file at an absolute path: from the home folder when it's in it, so it reads well and survives moves. */
export function linkTo(path: string, home: string, name = baseName(path)) {
  const h = home.replace(/\/+$/, '');
  const address = h && path.startsWith(`${h}/`) ? `~/${path.slice(h.length + 1)}` : path;
  return `[${name.replace(/[[\]]/g, '\\$&')}](${/[\s()<>]/.test(address) ? `<${address}>` : address})`;
}

/**
 * The folder a note's file is in, inside the Jot folder, for links relative to it: pages/<its folders>/,
 * notes/ for a meeting, recurring/<title>/ for an entry. (A folder Jot had to number, "Ideas 2", isn't known here.)
 */
export function noteDir(note: Pick<Note, 'title' | 'collection' | 'entries'>, collections: Collection[]) {
  if (note.entries) return `recurring/${fileName(note.title, 'Untitled')}`;
  if (!note.collection) return 'notes';
  if (note.collection === TOP) return 'pages';
  const names: string[] = [];
  const seen = new Set<string>();
  for (let c = collections.find((x) => x.id === note.collection); c && !seen.has(c.id); c = collections.find((x) => x.id === c!.parent)) {
    seen.add(c.id);
    names.unshift(fileName(c.name, 'Untitled'));
  }
  return ['pages', ...names].join('/');
}
