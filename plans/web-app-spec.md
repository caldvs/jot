# Spec: Jot on the phone, phases 1–2 (read on the phone, capture and tick off)

> **Superseded (2026-11-25):** the decision is now Dropbox, with no server of our own. See `plans/web-app.md`.
> This spec describes the Cloudflare version that was built (uncommitted) before that decision.


Goes with `plans/web-app.md` (the why and the options). Defaults taken where `web-app.md` §10 left a
decision open: **Cloudflare**, **Personal space only**, **email code via Cloudflare Access**, **phone edits
reach the Mac while Jot.app runs**, **phases 1 and 2 together**.

**Status (2026-11-25):** built and working locally, not deployed. Done: server (`cloud/`), phone app
(`phone/`, `src/mobile/`), phone offline copy and Mac bridge (`src/cloud/`), "Cloud sync…" in the Mac
palette, `check-cloud` (22 checks), `cloud/README.md` with the go-live steps and the Shortcut. Tried
end to end on this Mac: bridge (from a scratch copy of dev-folder) → local server → phone app at iPhone
size → tick and add → bridge back into the folder, both directions. Not yet tried: the bridge inside the
real Mac app, a real iPhone (install, offline, sign-in), Cloudflare Access. Follow-ups: the phone bundle
pulls in desktop code through `TodayView`'s `nextMeeting` (775 KB; move it to its own file), long links in
to-do titles show in full, the service token sits in the Mac app's local storage rather than the Keychain.

Built and tested locally first. Creating the Cloudflare account, buying the domain and deploying wait for
you (they cost money or create accounts), see "Go live" at the end.

## Scope

In: cloud store with versions, the phone app (Today, To-dos, Notes/Meetings to read, capture, tick, set a
date), offline on the phone, the Mac sync bridge (two-way, with `merge.ts`), images Mac → phone, an iOS
Shortcut capture endpoint, nightly backup, sign-in.

Out (later phases): push reminders, editing note bodies on the phone, photos from the phone, more than one
space on the phone, live WebSocket updates, headless Mac sync.

## Where the code goes

All new, so it can't collide with work in the existing files:

| Path | What |
|---|---|
| `cloud/` | The server: a Cloudflare Worker (`wrangler.toml`, own `package.json`). |
| `cloud/src/index.ts` | Routes, sign-in check, CORS, static app. |
| `cloud/src/space.ts` | `Space`, a Durable Object per space: files, versions, history, capture, backup. |
| `cloud/src/auth.ts` | Checks Cloudflare Access's signed token (RS256 against the team's keys). |
| `src/cloud/paths.ts` | Which paths sync (shared by server, phone, Mac). |
| `src/cloud/replica.ts` | The phone's `Folder`: a copy of the space in IndexedDB that syncs with the server and merges. |
| `src/cloud/bridge.ts` | The Mac's sync between the local folder and the server. |
| `src/mobile/` | The phone app: `main.tsx`, `Mobile.tsx`, `mobile.css`, small views. |
| `phone/index.html`, `phone/public/` | The phone entry page, manifest, service worker, icons. |
| `vite.phone.config.ts` | Builds the phone app to `dist-phone/` and serves it in dev on :5183, `/api` → :8787. |
| `scripts/check-cloud.ts` | Checks for the replica and bridge merges (runs in `npm test`). |

One-line hooks in shared files: `src/folder.ts` (pick the cloud folder in the phone build),
`src/useData.ts` (re-read on a `jot:folder-changed` event, like on focus), `src/main.tsx` (start the bridge
in the Mac app when it's set up).

## Server

**Paths that sync:** what Jot reads today: `*.md` anywhere (no dot folders) and `.jot/*.json`; plus images
under `attachments/`. No `..`, no empty or dot segments.

**Durable Object `Space`** (one per space id, e.g. `personal`), SQLite:

- `files(path PRIMARY KEY, text NULL, ver)`: `text` NULL = deleted (kept, so "what changed since" sees it).
- `meta(key, value)`: `version`.
- `history(ver, path, old_text, at)`: the text each write replaced; pruned after 90 days.

**Routes** (all under sign-in):

| Route | Does |
|---|---|
| `GET /api/s/:space/read?since=N` | `{version, files: [[path, text\|null], …]}`: files changed after N (all live files when N is 0). |
| `POST /api/s/:space/write` `{base, changes}` | Atomic. 409 `{version}` when `base ≠ version`. Else applies, bumps the version, returns `{version}`. |
| `GET /api/s/:space/image?path=` / `PUT` (raw body) | Images in R2 at `spaces/:space/<path>`. PUT never overwrites a different image (409). |
| `POST /api/s/:space/capture` `{kind: "todo"\|"note", text}` | Adds through `fromFiles` → add → `toFiles`, so the file format is exactly the app's. For Shortcuts. |
| `GET /api/me` | Who's signed in (for the app's settings). |

Static: the built phone app (`dist-phone/`) is served by the same Worker (Workers static assets), so one
hostname and one sign-in policy covers everything.

**Backups:** the Durable Object's alarm runs nightly, writes all live files as one JSON to R2
`backups/:space/YYYY-MM-DD.json`, keeps 60, and prunes history.

**Sign-in:** Cloudflare Access in front of the hostname. The Worker also checks the
`Cf-Access-Jwt-Assertion` header against `ACCESS_TEAM` + `ACCESS_AUD`. With neither set it refuses
everything, unless `DEV_NO_AUTH=1` (only in `cloud/.dev.vars`, which is never deployed).
CORS: only `tauri://localhost` (the Mac app) and `http://localhost:5181`, so the Mac app's bridge can call it.

## Phone app

**The phone's folder (`replica.ts`).** IndexedDB holds `server` (files at `version`) and `pending` (local
changes not yet on the server). `read()` syncs (up to ~4 s, then gives up quietly) and returns
`server + pending`. `write()` adds to `pending`, saves it, and syncs in the background. Syncing:

1. `GET ?since=version`.
2. Nothing pending → done. Server unchanged → `POST` pending.
3. Server changed (or 409) → `mergeData(old server, old server + pending, new server)`; pending becomes the
   difference between the new server files and the merged result; `POST` again (up to 3 tries).
4. If anything came in, fire `jot:folder-changed` so `useData` re-reads.

Because the replica merges itself, `useData`'s save flow is unchanged. With no signal, pending just waits
(saved in IndexedDB) and the sync dot turns orange. It syncs on open, on coming back to the app, on `online`,
and every 30 s while open.

**Screens** (as in `mockups/phone.html`, light only):

- Tab bar: **Today · To-dos · Notes · Meetings** (Meetings only when the space shows meetings).
- **Today:** today's meetings (the same `nextMeeting` the Mac uses), to-dos due today or overdue, then done today.
- **To-dos:** open to-dos grouped Overdue / Today / This week / Later / No date. Tap the circle to tick;
  tap the row for a sheet: Today, Tomorrow, This weekend, Next week, No date, Move to Trash.
- **Notes / Meetings:** lists; tap opens a read-only page (markdown rendered: headings, lists, checkboxes,
  bold/italic/code, links, images through `/api/…/image`). Meetings show entries newest first.
- **+** capture sheet: To-do / Note, quick dates for a to-do. Same text rules as ⌃⌥J.
- Header: space name and the sync dot ("Synced", "Offline · 2 waiting", "Can't sync: …").

**Installable:** `manifest.webmanifest` (standalone, light theme), Apple touch icon from `src-tauri/icons`,
a service worker that caches the app shell (network first for `/api`, never caches `/api`), safe-area padding,
`navigator.storage.persist()`.

## Mac bridge (`bridge.ts`)

Set up per machine (not in the synced folder): `{url, clientId, clientSecret, space}` in the Mac app's local
storage, entered with a "Cloud sync…" dialog. With nothing set up, nothing runs.

Keeps `synced` (files + version last agreed with the server). Each run (after each save, on focus, every 30 s):

1. Read the folder; `GET ?since=synced.version`.
2. Only local changed → `POST` the difference. Only the server changed → write the difference to the folder.
   Both → `mergeData(synced, local, server)`, write to both (retry on 409).
3. First run with no `synced`: merge with an empty base (union; Mac wins a field both have).
4. Images: every `attachments/…` linked from a note that the server lacks is uploaded (Mac → phone).
5. After writing the folder: `jot:folder-changed`, so the window shows it now.

`useData`'s own save already re-reads and merges if the bridge wrote meanwhile, so the two can't overwrite
each other.

## Shortcut ("Add to Jot")

One iOS Shortcut: Receive text/URLs from the share sheet (or ask for text) → `POST /api/s/personal/capture`
with headers `CF-Access-Client-Id` / `CF-Access-Client-Secret` and `{kind, text}`. Instructions written in
`cloud/README.md`.

## Checks

- `scripts/check-cloud.ts`: replica sync and bridge runs against an in-memory server: offline edits, both
  sides ticking/renaming the same to-do, a note added on each side, a deletion against an edit, 409 retries,
  first run.
- By hand: `wrangler dev` + `vite --config vite.phone.config.ts`, phone layout in the browser pane at
  iPhone size; a bridge run against a scratch folder (never `~/Documents/Jot`).

## Go live (needs you)

1. Cloudflare account (free) and a domain (~$10–12/yr).
2. Zero Trust: an Access application for `jot.<domain>`, policy "emails: you", session 30 days; a service
   token for the Mac and the Shortcut. Copy the team name and the application's AUD into `wrangler.toml`.
3. `cd cloud && npx wrangler login && npm run deploy` (builds the phone app and deploys).
4. On the Mac: Jot → Cloud sync… → paste the URL and service token. On the phone: open the URL in
   Safari, Add to Home Screen, sign in inside the installed app.
