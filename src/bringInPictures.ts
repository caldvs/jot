/**
 * Pictures that live outside the Jot folder, brought in.
 *
 * Notes copied in from Notion or Obsidian keep their pictures where those apps put them: a Notion export links
 * them by a path relative to the page (`![Untitled](../../Vehicle/Photo.png)`, often outside the Jot folder), and
 * Obsidian embeds them by name (`![[Photo.png]]`, found anywhere in its vault). Notion's file blocks come out as a
 * plain link on a line of its own (`File: [Photo.png](<../../Vehicle/Photo.png>)`), which other apps show as a link,
 * not the picture; when it's a picture, Jot makes it one. Jot only shows pictures in its
 * attachments/ folder, so on load it copies each one there and points the link at the copy. The original files are
 * left where they are. A picture that can't be found keeps its link as it was.
 */
import type { Files } from './format';
import { slugTag } from './store';

/** One picture to bring in: `from` is a path from the Jot folder (it may start with ../), or `name:` and a file name. */
export type Wanted = { from: string; to: string };

const IMAGE = /\.(png|jpe?g|gif|webp|heic|svg)$/i;
/** `![alt](path)` or `![alt](<path with spaces>)`, with an optional "title". */
const MD = /!\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))(?:\s+"[^"]*")?\)/g;
/** `![[Photo.png]]`, `![[Photo.png|300]]`. */
const WIKI = /!\[\[([^\]|#]+)(?:[|#][^\]]*)?\]\]/g;
/** A line that is only a link, perhaps after `File:` (how Notion exports a file block): `File: [Photo.png](<path>)`. */
const LINK_LINE = /^(\s*)((?:(?:File|Image|Picture):\s*)?\[([^\]]*)\]\((?:<([^>]+)>|([^)\s]+))\))\s*$/;

/** Files with notes in them (the same places Jot writes notes). */
const isNoteFile = (p: string) => p === 'todos.md' || /^(notes|people|pages|recurring|scratch)\/.+\.md$/.test(p);

const decode = (s: string) => {
  try {
    return decodeURI(s);
  } catch {
    return s;
  }
};

/** `dir` joined with a relative path, with . and .. worked out. It may climb above the folder (`../x`). */
function join(dir: string, rel: string) {
  const out: string[] = dir ? dir.split('/') : [];
  for (const part of rel.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..' && out.length && out[out.length - 1] !== '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

/** Each picture link in a file's text that points outside attachments/, with where to find the picture. */
function linksIn(path: string, text: string) {
  const dir = path.split('/').slice(0, -1).join('/');
  const out: { at: number; length: number; alt: string; from: string }[] = [];
  let fenced = false;
  let offset = 0;
  /** Where a linked picture is, from the Jot folder; null for anything to leave alone. */
  const fromLink = (link: string) => {
    const src = decode(link);
    // Web pictures show as they are; data: and file: links are left alone.
    if (/^[a-z][a-z\d+.-]*:/i.test(src) || src.startsWith('/') || !IMAGE.test(src)) return null;
    const from = join(dir, src);
    return from.startsWith('attachments/') ? null : from;
  };
  for (const line of text.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    if (!fenced) {
      for (const m of line.matchAll(MD)) {
        const from = fromLink(m[2] ?? m[3]);
        if (from) out.push({ at: offset + m.index!, length: m[0].length, alt: m[1], from });
      }
      const l = LINK_LINE.exec(line);
      const from = l && fromLink(l[4] ?? l[5]);
      if (l && from) out.push({ at: offset + l[1].length, length: l[2].length, alt: l[3], from });
      for (const m of line.matchAll(WIKI)) {
        const name = m[1].trim();
        if (!IMAGE.test(name)) continue;
        out.push({ at: offset + m.index!, length: m[0].length, alt: '', from: `name:${name}` });
      }
    }
    offset += line.length + 1;
  }
  return out;
}

/** Where a picture goes in attachments/: the note's name and the picture's, so two `Untitled.png`s don't meet. */
function target(path: string, from: string) {
  const note = slugTag(path.split('/').pop()!.replace(/\.md$/, '')) || 'note';
  const file = from.replace(/^name:/, '').split('/').pop()!;
  const ext = file.split('.').pop()!.toLowerCase();
  // Kept short: some screenshots have names hundreds of letters long.
  const stem = slugTag(file.slice(0, -(ext.length + 1))).slice(0, 60).replace(/-$/, '') || 'image';
  return `attachments/${note}-${stem}.${ext}`;
}

/** Every picture in the folder's notes that isn't in attachments/ yet. */
export function outsidePictures(files: Files): Wanted[] {
  const seen = new Map<string, Wanted>();
  for (const [path, text] of files) {
    if (!isNoteFile(path)) continue;
    for (const l of linksIn(path, text)) {
      const key = `${path}\n${l.from}`;
      if (!seen.has(key)) seen.set(key, { from: l.from, to: target(path, l.from) });
    }
  }
  return [...seen.values()];
}

/**
 * The notes' text with each brought-in picture linked from attachments/, as Jot links its own (relative to the
 * file, so other markdown apps find it too). `got` maps a Wanted's `from` and `to` (see `gotKey`) to the path it
 * was copied to; links not in it stay as they were.
 */
export function relinkPictures(files: Files, got: Map<string, string>): [string, string][] {
  const out: [string, string][] = [];
  for (const [path, text] of files) {
    if (!isNoteFile(path)) continue;
    const links = linksIn(path, text);
    if (!links.length) continue;
    const up = '../'.repeat(path.split('/').length - 1);
    let next = text;
    // From the end, so earlier offsets still hold.
    for (const l of [...links].reverse()) {
      const to = got.get(gotKey({ from: l.from, to: target(path, l.from) }));
      if (!to) continue;
      next = next.slice(0, l.at) + `![${l.alt}](${encodeURI(up + to)})` + next.slice(l.at + l.length);
    }
    if (next !== text) out.push([path, next]);
  }
  return out;
}

export const gotKey = (w: Wanted) => `${w.from}\n${w.to}`;

/** Pictures already looked for and not found, this session: not looked for again on every focus. */
const missing = new Set<string>();

/**
 * Brings in any outside pictures and returns the notes to write with their new links (empty if there were none).
 * `bring` copies [from, to] pairs and says where each landed (null if it wasn't found).
 */
export async function bringInPictures(files: Files, bring: (items: [string, string][]) => Promise<(string | null)[]>): Promise<[string, string][]> {
  const wanted = outsidePictures(files).filter((w) => !missing.has(gotKey(w)));
  if (!wanted.length) return [];
  const landed = await bring(wanted.map((w) => [w.from, w.to]));
  const got = new Map<string, string>();
  wanted.forEach((w, i) => (landed[i] ? got.set(gotKey(w), landed[i]!) : missing.add(gotKey(w))));
  return relinkPictures(files, got);
}
