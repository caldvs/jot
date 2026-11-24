/**
 * What a web address points to, worked out from the address alone (Jot never looks pages up):
 * the site, a short form of the address, and for tools people link to every day a chip naming the
 * thing itself — "acme/jot #42", "PLT-318", "Onboarding v2".
 */

/** A bare address in text. Trailing punctuation ("see https://x.com/a.") isn't part of it. */
export const URL_RE = /(^|[\s(])(https?:\/\/[^\s<>()]*[^\s<>().,;:!?'"’”])/g;

/** [words](address) */
export const MD_LINK_RE = /\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g;

export type Link = {
  url: string;
  /** "github.com" */
  host: string;
  /** "/acme/jot/pull/42", shortened. */
  path: string;
  /** What the site is called: "GitHub", or the host for sites Jot doesn't know. */
  site: string;
  /** The site's mark: a letter on its colour. */
  mark: { letter: string; color: string };
  /** For known tools: what it is, and a quieter detail ("#42", "API rate limits"). */
  chip?: { name: string; detail?: string };
  /** A readable name for the link in a sentence: the chip, a page's slug, or the short address. */
  name: string;
};

/** Known tools, by host (and path, where one host serves several, like Atlassian's). First match wins. */
const SITES: { test: RegExp; path?: RegExp; site: string; color: string; letter?: string }[] = [
  { test: /(^|\.)github\.com$/, site: 'GitHub', color: '#24292f' },
  { test: /(^|\.)gitlab\.com$/, site: 'GitLab', color: '#e2432a' },
  { test: /(^|\.)figma\.com$/, site: 'Figma', color: '#a259ff' },
  { test: /(^|\.)linear\.app$/, site: 'Linear', color: '#5e6ad2' },
  { test: /\.atlassian\.net$/, path: /^\/wiki(\/|$)/, site: 'Confluence', color: '#1868db', letter: 'C' },
  { test: /\.atlassian\.net$/, site: 'Jira', color: '#1868db', letter: 'J' },
  { test: /(^|\.)trello\.com$/, site: 'Trello', color: '#0c66e4', letter: 'T' },
  { test: /(^|\.)bitbucket\.org$/, site: 'Bitbucket', color: '#0c66e4', letter: 'B' },
  { test: /(^|\.)miro\.com$/, site: 'Miro', color: '#e8b400', letter: 'M' },
  { test: /^docs\.google\.com$/, site: 'Google Docs', color: '#1a73e8', letter: 'D' },
  { test: /^drive\.google\.com$/, site: 'Google Drive', color: '#1e8e3e', letter: 'D' },
  { test: /(^|\.)notion\.(so|site)$/, site: 'Notion', color: '#37352f' },
  { test: /(^|\.)(youtube\.com|youtu\.be)$/, site: 'YouTube', color: '#ff0000', letter: 'Y' },
  { test: /(^|\.)slack\.com$/, site: 'Slack', color: '#611f69' },
  { test: /(^|\.)spotify\.com$/, site: 'Spotify', color: '#1db954', letter: 'S' },
];

const PALETTE = ['#007aff', '#5856d6', '#af52de', '#ff2d55', '#ff9500', '#34c759', '#00a3bf', '#a1876a'];
const hashColor = (s: string) => PALETTE[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];

const ISSUE = /^[A-Z][A-Z\d]+-\d+$/i;

const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** "designing-better-tooltips" → "Designing better tooltips"; null if it isn't words. */
export function slugName(segment: string): string | null {
  const s = decode(segment).replace(/\.(html?|php|aspx?)$/i, '');
  const words = s.split(/[-_+]+/).filter(Boolean);
  if (words.length < 2 || !words.some((w) => /\p{L}{3,}/u.test(w)) || words.every((w) => /^[\da-f]+$/i.test(w))) return null;
  // Notion and the like end slugs in a long id: drop it.
  if (/^[\da-f]{16,}$/i.test(words[words.length - 1])) words.pop();
  if (words.length < 1) return null;
  const text = words.join(' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The address shortened for reading: no "https://www.", no query, the path cut to `max` letters. */
export function shortPath(path: string, max = 24) {
  const p = decode(path).replace(/\/+$/, '');
  return p.length > max ? `${p.slice(0, max - 1)}…` : p;
}

export function linkInfo(raw: string): Link | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^www\./, '');
  const known = SITES.find((s) => s.test.test(host) && (!s.path || s.path.test(u.pathname)));
  const parts = u.pathname.split('/').filter(Boolean);
  const site = known?.site ?? host;
  const mark = { letter: (known?.letter ?? (known?.site ?? host).charAt(0)).toUpperCase(), color: known?.color ?? hashColor(host) };
  const chip = known ? chipFor(known.site, parts, u) : undefined;
  const slug = parts.length ? slugName(parts[parts.length - 1]) : null;
  const path = shortPath(u.pathname);
  const name = chip ? [chip.name, chip.detail?.startsWith('#') ? chip.detail : ''].filter(Boolean).join(' ') : slug ?? `${host}${path}`;
  return { url: raw, host, path, site, mark, chip, name };
}

function chipFor(site: string, p: string[], u: URL): Link['chip'] {
  switch (site) {
    case 'GitHub':
    case 'GitLab':
    case 'Bitbucket': {
      if (p.length < 2) return p[0] ? { name: p[0] } : undefined;
      const repo = `${p[0]}/${p[1]}`;
      const i = p.findIndex((x) => /^(pull|pulls|pull-requests|issues|merge_requests|discussions)$/.test(x));
      if (i > 1 && /^\d+$/.test(p[i + 1] ?? '')) return { name: repo, detail: `#${p[i + 1]}` };
      if (p[2] === 'commit' && p[3]) return { name: repo, detail: p[3].slice(0, 7) };
      return { name: repo };
    }
    case 'Figma': {
      const name = p[2] ? slugName(p[2]) ?? decode(p[2]).replace(/[-_]+/g, ' ') : null;
      return name ? { name } : { name: 'Figma file' };
    }
    case 'Linear': {
      const i = p.indexOf('issue');
      if (i >= 0 && p[i + 1]) return { name: p[i + 1].toUpperCase(), detail: p[i + 2] ? slugName(p[i + 2]) ?? undefined : undefined };
      return undefined;
    }
    case 'Jira': {
      // An issue: /browse/KEY-1, /jira/…/issues/KEY-1, or ?selectedIssue=KEY-1 on a board.
      const key = [u.searchParams.get('selectedIssue'), p[p.indexOf('browse') + 1], p[p.indexOf('issues') + 1]].find((k) => k && ISSUE.test(k));
      if (key) return { name: key.toUpperCase() };
      // A project or its board: /jira/software/projects/KEY/boards/1
      const proj = p[p.indexOf('projects') + 1];
      if (p.includes('projects') && proj) return { name: proj.toUpperCase(), detail: p.includes('boards') ? 'board' : p.includes('list') ? 'list' : undefined };
      return undefined;
    }
    case 'Confluence': {
      // /wiki/spaces/KEY/pages/123/Page-Title, or a space's overview.
      const space = p[p.indexOf('spaces') + 1];
      const i = p.indexOf('pages');
      const title = i >= 0 ? p.slice(i + 1).find((x) => !/^\d+$/.test(x) && x !== 'edit-v2') : undefined;
      if (title) return { name: decode(title).replace(/\+/g, ' ').replace(/[-_]+/g, ' ').trim(), detail: space?.toUpperCase() };
      if (space) return { name: `${space.toUpperCase()} space` };
      return undefined;
    }
    case 'Trello': {
      // /b/id/board-name, /c/id/12-card-name
      const slug = (p[0] === 'b' || p[0] === 'c') && p[2] ? p[2].replace(/^\d+-/, '') : null;
      const name = slug ? slugName(slug) ?? decode(slug) : null;
      return name ? { name, detail: p[0] === 'c' ? 'card' : undefined } : undefined;
    }
    case 'Miro':
      // A board's address is only an id: its name would need a lookup.
      return p[0] === 'app' && p[1] === 'board' ? { name: 'Miro board' } : undefined;
    case 'Google Docs': {
      const kind = { document: 'Google Doc', spreadsheets: 'Google Sheet', presentation: 'Google Slides', forms: 'Google Form' }[p[0] as string];
      return kind ? { name: kind } : undefined;
    }
    case 'Notion': {
      const name = p.length ? slugName(p[p.length - 1]) : null;
      return name ? { name } : undefined;
    }
    case 'YouTube':
      return { name: 'YouTube video' };
    case 'Spotify': {
      const kind = { album: 'album', track: 'song', playlist: 'playlist', episode: 'episode', show: 'podcast', artist: 'artist' }[p[0] as string];
      return kind ? { name: `Spotify ${kind}` } : undefined;
    }
    default:
      return undefined;
  }
}

/** Opens an address in the browser: through the Mac app, or a new tab when Jot runs in one. */
export function openLink(url: string) {
  if (!/^https?:\/\//i.test(url)) return;
  const tauri = (window as unknown as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__;
  if (tauri) void tauri.invoke('open_url', { url });
  else window.open(url, '_blank', 'noopener,noreferrer');
}

/** A link's text pieces in a to-do title: plain text and links, in order. */
export function splitLinks(text: string): (string | { url: string; text?: string })[] {
  const out: (string | { url: string; text?: string })[] = [];
  const re = new RegExp(`${MD_LINK_RE.source}|${URL_RE.source}`, 'g');
  let last = 0;
  for (const m of text.matchAll(re)) {
    const lead = m[3] ?? '';
    const at = m.index! + lead.length;
    out.push(text.slice(last, at));
    out.push(m[1] ? { url: m[2], text: m[1] } : { url: m[4] });
    last = m.index! + m[0].length;
  }
  out.push(text.slice(last));
  return out.filter((x) => x !== '');
}
