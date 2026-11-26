/**
 * Dropbox, from the phone's browser: signing in (OAuth with PKCE, so there's no secret in the app) and the
 * file calls Jot needs. The Dropbox app is set up with "App folder" access, so all Jot can ever see is
 * /Apps/Jot/ in your Dropbox: one folder per space (/Personal, /Work…). See plans/web-app.md.
 *
 * In development (npm run dev:phone) the same calls go to a stand-in served by vite.phone.config.ts, backed
 * by a folder on this Mac, so all of this can be tried without a Dropbox account.
 */
import { SignedOut, type Listing, type Remote, type Rev } from './remote';

export type Hosts = { api: string; content: string; authorize: string };
const REAL: Hosts = { api: 'https://api.dropboxapi.com', content: 'https://content.dropboxapi.com', authorize: 'https://www.dropbox.com/oauth2/authorize' };
const STAND_IN: Hosts = { api: '/__dropbox/api', content: '/__dropbox/content', authorize: '/__dropbox/authorize' };
/** The stand-in in development, unless VITE_DROPBOX_REAL is set to try a real Dropbox from the dev server. */
export const hosts: Hosts = import.meta.env.DEV && !import.meta.env.VITE_DROPBOX_REAL ? STAND_IN : REAL;

// ---- Signing in ----

const TOKEN_KEY = 'jot.dropbox';
const PENDING_KEY = 'jot.dropbox.pending';
const APP_KEY_KEY = 'jot.dropbox.appKey';
type Saved = { appKey: string; refresh: string; access?: string; expires?: number };

/** The Dropbox app's key: built in (VITE_DROPBOX_APP_KEY), or typed in on the Connect screen. It isn't a secret. */
export const appKey = (): string => (import.meta.env.VITE_DROPBOX_APP_KEY as string | undefined) || localStorage.getItem(APP_KEY_KEY) || (hosts === STAND_IN ? 'stand-in' : '');
export const setAppKey = (k: string) => localStorage.setItem(APP_KEY_KEY, k.trim());

const redirectUri = () => `${location.origin}/`;
const saved = (): Saved | null => {
  try {
    return JSON.parse(localStorage.getItem(TOKEN_KEY) ?? 'null');
  } catch {
    return null;
  }
};
export const signedIn = () => !!saved()?.refresh;
export const signOut = () => localStorage.removeItem(TOKEN_KEY);

const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

/** Goes to Dropbox's sign-in page; it comes back to this page with ?code=…. */
export async function signIn() {
  const key = appKey();
  if (!key) throw new Error('No Dropbox app key');
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  const challenge = b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const state = b64url(crypto.getRandomValues(new Uint8Array(16)));
  sessionStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, key }));
  // Also kept in localStorage: an iOS home-screen app can lose sessionStorage on the way back.
  localStorage.setItem(PENDING_KEY, JSON.stringify({ verifier, state, key }));
  const q = new URLSearchParams({ client_id: key, response_type: 'code', code_challenge: challenge, code_challenge_method: 'S256', redirect_uri: redirectUri(), token_access_type: 'offline', state });
  location.assign(`${hosts.authorize}?${q}`);
}

async function tokenCall(body: Record<string, string>) {
  const r = await fetch(`${hosts.api}/oauth2/token`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
  if (r.status === 400 || r.status === 401) throw new SignedOut();
  if (!r.ok) throw new Error(`Dropbox sign-in: ${r.status} ${await r.text()}`);
  return (await r.json()) as { access_token: string; expires_in: number; refresh_token?: string };
}

/** Back from Dropbox's sign-in page: swaps the code for tokens. True if this page load was that. */
export async function finishSignIn(): Promise<boolean> {
  const q = new URLSearchParams(location.search);
  const code = q.get('code');
  if (!code && !q.get('error')) return false;
  const raw = sessionStorage.getItem(PENDING_KEY) ?? localStorage.getItem(PENDING_KEY);
  sessionStorage.removeItem(PENDING_KEY);
  localStorage.removeItem(PENDING_KEY);
  history.replaceState(null, '', location.pathname);
  const pending = raw ? (JSON.parse(raw) as { verifier: string; state: string; key: string }) : null;
  if (!code || !pending || q.get('state') !== pending.state) return true;
  const t = await tokenCall({ grant_type: 'authorization_code', code, client_id: pending.key, code_verifier: pending.verifier, redirect_uri: redirectUri() });
  localStorage.setItem(TOKEN_KEY, JSON.stringify({ appKey: pending.key, refresh: t.refresh_token!, access: t.access_token, expires: Date.now() + t.expires_in * 1000 } satisfies Saved));
  return true;
}

let refreshing: Promise<string> | null = null;
/** A current access token (they last about 4 hours), refreshed when needed. */
async function accessToken(force = false): Promise<string> {
  const s = saved();
  if (!s?.refresh) throw new SignedOut();
  if (!force && s.access && (s.expires ?? 0) > Date.now() + 60_000) return s.access;
  refreshing ??= tokenCall({ grant_type: 'refresh_token', refresh_token: s.refresh, client_id: s.appKey })
    .then((t) => {
      localStorage.setItem(TOKEN_KEY, JSON.stringify({ ...s, access: t.access_token, expires: Date.now() + t.expires_in * 1000 }));
      return t.access_token;
    })
    .catch((e) => {
      if (e instanceof SignedOut) signOut();
      throw e;
    })
    .finally(() => (refreshing = null));
  return refreshing;
}

// ---- Calls ----

/** Dropbox-API-Arg is a header, so anything outside ASCII goes as \uXXXX. */
const headerJson = (v: unknown) => JSON.stringify(v).replace(/[\u007f-￿]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

type DropboxError = { error_summary?: string; error?: { '.tag'?: string } };
class Refused extends Error {
  constructor(public body: DropboxError) {
    super(body.error_summary ?? 'Refused');
  }
}

/** One call, with the token; signs in again once if the token was turned away. */
async function call(url: string, init: RequestInit, retried = false): Promise<Response> {
  const token = await accessToken(retried);
  const r = await fetch(url, { ...init, headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` } });
  if (r.status === 401) {
    if (retried) {
      signOut();
      throw new SignedOut();
    }
    return call(url, init, true);
  }
  if (r.status === 409) throw new Refused(await r.json().catch(() => ({})));
  if (r.status === 429 || r.status >= 500) throw new Error(`Dropbox is busy (${r.status}); will try again`);
  if (!r.ok) throw new Error(`Dropbox: ${r.status} ${await r.text()}`);
  return r;
}
const rpc = async <T,>(endpoint: string, arg: unknown): Promise<T> =>
  (await call(`${hosts.api}/2/${endpoint}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(arg) })).json();

type Entry = { '.tag': 'file' | 'folder' | 'deleted'; path_display?: string; path_lower?: string; rev?: string };
type Page = { entries: Entry[]; cursor: string; has_more: boolean };

/** The space folders in Jot's app folder: those with a .jot/space.json, with its text. */
export async function listSpaces(): Promise<{ name: string; spaceJson: string | null }[]> {
  const page = await rpc<Page>('files/list_folder', { path: '', recursive: false });
  const folders = page.entries.filter((e) => e['.tag'] === 'folder').map((e) => e.path_display!.slice(1));
  const out = await Promise.all(
    folders.map(async (name) => {
      try {
        return { name, spaceJson: (await dropbox(name).download('.jot/space.json')).text };
      } catch {
        return { name, spaceJson: null };
      }
    }),
  );
  return out;
}

/** The Remote for one space: the folder /<space> in Jot's app folder. */
export function dropbox(space: string): Remote {
  const root = `/${space}`;
  const full = (p: string) => `${root}/${p}`;
  // Dropbox paths ignore case; these give back the name as the folder writes it.
  const rel = (e: Entry) => {
    const p = e.path_display ?? e.path_lower ?? '';
    return p.toLowerCase().startsWith(`${root.toLowerCase()}/`) ? p.slice(root.length + 1) : null;
  };
  const links = new Map<string, { url: string; until: number }>();

  const list = async (cursor: string | null): Promise<Listing> => {
      let page: Page;
      try {
        page = cursor ? await rpc<Page>('files/list_folder/continue', { cursor }) : await rpc<Page>('files/list_folder', { path: root, recursive: true, include_deleted: false });
      } catch (e) {
        // An old cursor Dropbox has forgotten ("reset"), or the folder isn't there yet.
        if (e instanceof Refused && cursor && /reset/.test(e.message)) return list(null);
        if (e instanceof Refused && /not_found/.test(e.message)) return { cursor: '', changes: [], full: true };
        throw e;
      }
      const changes: Listing['changes'] = [];
      for (;;) {
        for (const e of page.entries) {
          const p = rel(e);
          if (!p) continue;
          if (e['.tag'] === 'file') changes.push({ path: p, rev: e.rev! });
          else if (e['.tag'] === 'deleted') changes.push({ path: p, rev: null });
          // A deleted folder: everything under it goes, which the phone works out from what it has.
          if (e['.tag'] === 'deleted') changes.push({ path: `${p}/`, rev: null });
        }
        if (!page.has_more) break;
        page = await rpc<Page>('files/list_folder/continue', { cursor: page.cursor });
      }
      return { cursor: page.cursor, changes, full: !cursor };
  };

  return {
    list,

    async download(path) {
      const r = await call(`${hosts.content}/2/files/download`, { method: 'POST', headers: { 'Dropbox-API-Arg': headerJson({ path: full(path) }) } });
      const meta = JSON.parse(r.headers.get('Dropbox-API-Result') ?? '{}') as Entry;
      return { text: await r.text(), rev: meta.rev ?? '' };
    },

    async upload(path, text, rev) {
      const mode: unknown = rev ? { '.tag': 'update', update: rev } : { '.tag': 'add' };
      try {
        const r = await call(`${hosts.content}/2/files/upload`, {
          method: 'POST',
          headers: { 'content-type': 'application/octet-stream', 'Dropbox-API-Arg': headerJson({ path: full(path), mode, autorename: false, mute: true, strict_conflict: true }) },
          body: new TextEncoder().encode(text),
        });
        return { ok: true, rev: ((await r.json()) as Entry).rev! };
      } catch (e) {
        if (e instanceof Refused && /conflict/.test(e.message)) return { ok: false };
        throw e;
      }
    },

    async remove(path, rev) {
      try {
        await rpc('files/delete_v2', { path: full(path), parent_rev: rev });
        return { ok: true };
      } catch (e) {
        if (e instanceof Refused && /not_found/.test(e.message)) return { ok: true }; // already gone
        if (e instanceof Refused) return { ok: false };
        throw e;
      }
    },

    async imageUrl(path) {
      const had = links.get(path);
      if (had && had.until > Date.now()) return had.url;
      const { link } = await rpc<{ link: string }>('files/get_temporary_link', { path: full(path) });
      links.set(path, { url: link, until: Date.now() + 3 * 3600_000 });
      return link;
    },

    async putImage(path, bytes) {
      await call(`${hosts.content}/2/files/upload`, {
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'Dropbox-API-Arg': headerJson({ path: full(path), mode: { '.tag': 'add' }, autorename: false, mute: true }) },
        body: bytes,
      }).catch((e) => {
        if (!(e instanceof Refused)) throw e; // already there
      });
    },
  };
}

export type { Rev };
