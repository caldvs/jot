# Jot on the phone: a web app you install from Safari, synced through Dropbox

Status: **phone side built (uncommitted), not yet tried against real Dropbox.** Reworked 2026-11-25 after
the decision to use **Dropbox instead of a server of our own** ("happy to run the Dropbox Mac app if it
means I don't have to run a tiny server"). The Cloudflare server code has been deleted; the earlier plan is
summarised in the appendix. Setup steps: `phone/README.md`.
Mockups: `mockups/phone.html`.

## The plan in one paragraph

Move the Jot folder into Dropbox. The Mac app keeps reading and writing plain markdown exactly as now, and the
**Dropbox Mac app** carries it to the cloud: no Jot code runs on the Mac for sync. The phone runs the same
React app as an installable web app (static files on free hosting) that talks **straight to Dropbox's API**
from the browser, signed in with your Dropbox account. It keeps a copy of the folder on the phone, works
offline, and merges its edits with the Mac's using the existing `merge.ts`, using each file's Dropbox
revision to spot clashes. **Cost: $0** (Dropbox Basic and free static hosting; a domain is optional).
**What's lost compared with the server plan:** notifications sent to the phone by a server. The plan replaces
them with an Apple Reminders mirror written by the Mac app (§5), and accepts that phone-only reminders work
only while the Mac app is running.

---

## 1. What the code already gives us

| File | What matters for this plan |
|---|---|
| `src/folder.ts` | One small `Folder` interface. The phone gets one more implementation that reads and writes Dropbox. |
| `src/useData.ts` | On every save it re-reads the folder and three-way merges if anything moved; it re-reads on focus and every 60 s in the background. **This is what makes the Mac side need no sync code:** when Dropbox drops the phone's edit into the folder, Jot picks it up and merges it with anything unsaved. |
| `src/merge.ts` | Three-way merge by id then field. Weak spot: a note body is one field (§3). |
| `src/format.ts` | Data ⇄ files. Writes ids for everything, so both devices call things the same. |
| `src-tauri/src/lib.rs` | Writes go to a temp file then rename, so Dropbox never uploads half a note. The folder can be anywhere (`pick_folder` / `use_folder` with "bring my notes"), so moving it into Dropbox needs no code. |
| Already built for the server plan | `src/cloud/files.ts` (which files sync, merging whole file sets), `src/cloud/replica.ts` (the phone's offline copy and merge loop), `src/mobile/` (phone screens), `phone/` (install files), `check-cloud`. Reused with a Dropbox back end (§8). |

Your data: 40 files, under 1 MB (mostly images). Dropbox Basic gives 2 GB.

---

## 2. Where the data lives and how it syncs

```
 iPhone: Jot web app (static files)                 Mac
 ┌──────────────────────────────────┐   ┌─────────────────────────────────────┐
 │ same React app, phone layout     │   │ Jot.app: unchanged, folder is now   │
 │ Folder = Dropbox (HTTP API)      │   │   ~/Dropbox/Apps/Jot/Personal       │
 │ IndexedDB: files + revs, pending │   │ Dropbox app: syncs that folder      │
 └───────────────┬──────────────────┘   └──────────────────┬──────────────────┘
                 │ HTTPS, OAuth (PKCE)                      │ Dropbox's own sync
                 ▼                                          ▼
           ┌────────────────────── Dropbox: /Apps/Jot/ ──────────────────────┐
           │ Personal/todos.md, notes/, recurring/, pages/, attachments/,    │
           │ .jot/*.json  (one folder per space)                             │
           └─────────────────────────────────────────────────────────────────┘
```

**Mac.** Jot → move the folder into Dropbox (the existing "choose folder, bring my notes" flow). In the
Dropbox app mark the folder **Available offline**: on current macOS Dropbox lives in
`~/Library/CloudStorage/Dropbox` and can make files online-only, which would make Jot's reads slow or fail.

**Dropbox app on the developer site** (free, a few minutes): a "Scoped app" with **App folder** access, so
the phone can only ever see `/Apps/Jot/`, never the rest of your Dropbox. Permissions:
`files.metadata.read`, `files.content.read`, `files.content.write`. It can stay in "development" status:
that's allowed for your own account indefinitely.

**Phone: reading.** First time: `files/list_folder` (recursive) gets every file's path and **revision**
plus a **cursor**, then each file is downloaded once (`files/download`, ~40 requests; or one
`files/download_zip`). After that, `files/list_folder/continue` with the cursor returns only what changed
or was deleted since, so each sync is one small request plus downloads of the changed files. While the app
is open, `files/list_folder/longpoll` can wait for changes so edits on the Mac appear within seconds.

**Phone: writing.** Each changed file is uploaded with `files/upload`, mode **update with the revision the
phone last saw**. If the file changed in Dropbox since (the Mac wrote it), Dropbox refuses instead of
overwriting. The phone then downloads the new version, merges (§3), and uploads again. New files use mode
`add` (refused if one appeared meanwhile); deletions use `files/delete_v2` with the expected revision.

**No atomic multi-file writes.** Dropbox has no "write these three files together or not at all". A phone
save that touches `todos.md` and a meeting note can land as one then the other, and the Mac can read in
between. That's harmless here: `merge.ts` merges thing by thing, and the next read sees both. It does
mean the version-number check from the server plan becomes a per-file revision check.

**Images.** Shown on the phone by downloading them (cached in IndexedDB) or with
`files/get_temporary_link` (a 4-hour link). Photos from the phone (later) upload into `attachments/`.

### Spaces: which sync, and moving one into Dropbox

Spaces now exist (`src/Spaces.tsx`, `src/places.ts`): each space is its own folder with `.jot/space.json`
(name, colour, icon, hidden features); the Mac app keeps the list of space folders in its `settings.json`
and switches by reloading on the other folder.

**The rule: a space syncs to the phone exactly when its folder is inside `~/Dropbox/Apps/Jot/`.** The
phone's Dropbox token can only see that folder, so a space kept anywhere else (say Work in
`~/Documents/Jot Work`) is out of the phone's reach, not just hidden. Nothing to configure, and nothing
to get wrong.

- **On the phone:** it lists the folders under `/Apps/Jot/` that have a `.jot/space.json`, shows their
  name, colour and icon, and lets you switch (Personal first). Each space's hidden features (meetings,
  people…) are hidden on the phone too, because it's the same `space.json` read by the same code. Each
  space keeps its own copy and sync state on the phone.
- **Default:** Personal syncs; Work stays on the Mac only (see §4 on employer rules).

**Moving a space's folder into Dropbox** (once per space, phase 0):

1. Create the Dropbox app first (§2 above). Dropbox then creates `~/Dropbox/Apps/Jot/` on the Mac (the
   folder name has to match the app, so don't make it by hand first).
2. In Jot, switch to that space, then Spaces → add a space → choose a new empty folder
   `~/Dropbox/Apps/Jot/Personal` → **bring my notes**. That's the existing `use_folder(path, bring)`: it
   copies the whole folder (notes, `attachments/`, `.jot/` with `space.json`), adds the new folder to the
   space list and switches to it.
3. Take the old folder off the list (Spaces → forget; the folder itself stays). Keep it for a week as a
   backup, then delete it yourself.
4. In the Dropbox app, mark `Apps/Jot` **Available offline**.

Worth a small follow-up in `Spaces.tsx`: one **"Move this space's folder…"** action that does steps 2–3
together (copy, switch, forget the old path), so the old copy can't be edited by mistake afterwards.

**Imports (e.g. the Notion notes).** An import goes into whichever folder the space is in at the time, and
moving later copies everything, so imports don't have to wait for Dropbox. If phase 0 is already done,
import straight into `~/Dropbox/Apps/Jot/<Space>`; if not, import into the space's current folder and
it moves with the space. What matters more is **which space** they belong to: notes about employers
belong in Work, which by default doesn't sync to the phone.

---

## 3. Conflicts and offline use

**Offline on the phone.** Same as before: the app and the last copy of the files are on the phone; edits are
saved there as "pending" and the sync dot turns orange. When the phone is back online (on opening the app,
coming back to it, `online`, or every 30 s while open; iOS gives web apps no background sync) the phone
uploads with the revisions it last saw. Any file that changed meanwhile is merged and sent again.

**How the merge works.** For each refused file the phone has three versions: the one it last downloaded
(base), its own (mine), and Dropbox's new one (theirs). It runs `mergeFiles` from `src/cloud/files.ts`
(already written and tested), which runs `mergeData` from `merge.ts` over Jot's data: thing by thing, field
by field. Ticking a to-do on the phone while renaming it on the Mac keeps both, and so on.

**On the Mac, nothing new is needed for normal edits.** Dropbox writes the phone's change into the folder;
Jot re-reads on focus or within a minute, and its save already merges if the folder moved under unsaved edits.

**The new risk: Dropbox "conflicted copies".** If the Mac saves a file while Dropbox is still downloading
the phone's version of it (a window of seconds), Dropbox keeps both:
`todos (Callum's conflicted copy 2026-11-25).md`. Today Jot would read a conflicted copy in `notes/` as a
second note with the same id. Needs a small Mac change (phase 2): Jot spots `conflicted copy` files, merges
them into the real one (no common base is available, so it's a union where the Mac's version wins a field
both changed, and deletions may come back), moves the copy to Trash, and says so in a toast.

**Same gap as before:** both sides editing the same note body while offline → one wins. Fix in `merge.ts`
(line-level diff3 for bodies, and keep the losing text rather than drop it) before full editing on the
phone (phase 4).

---

## 4. Sign-in and security

- **The gate is your Dropbox account.** Turn on Dropbox two-step verification if it's off.
- **The phone signs in with Dropbox's OAuth (PKCE).** "Connect Dropbox" opens Dropbox's sign-in, you approve
  "Jot wants access to its own app folder", and Dropbox redirects back to the web app. PKCE means there's no
  app secret anywhere in the web app.
- **Do this inside the installed app**, not in Safari first: an installed iOS web app keeps its own storage.
  The redirect leaves the app's address and comes back; this usually works in a Home Screen app but is the
  first thing to test (phase 0).
- The phone keeps a **refresh token** in IndexedDB and gets short-lived access tokens (about 4 hours) from it.
  The refresh token can only reach `/Apps/Jot/`.
- **The web app's own address holds no data.** It's static files: anyone could load it, and they'd see a
  "Connect Dropbox" button and nothing else. A strict content security policy (only its own scripts,
  connections only to `api.dropboxapi.com` and `content.dropboxapi.com`) protects the stored token from
  injected scripts.
- **Lost phone:** Dropbox → Settings → Connected apps → remove Jot. That kills its token at once.
- **At rest:** Dropbox encrypts storage; not end-to-end. Same caveat as before for **Work** notes in a
  personal Dropbox: check your employer's rules. Default: Personal only.

---

## 5. Reminders and notifications on the phone

**What's lost:** with no server, nothing can send a push notification to the phone at a set time. An iOS
web app can't schedule notifications for itself, and Dropbox can't send them.

**Recommended replacement: the Mac copies timed to-dos into Apple Reminders.** The Mac app already works
out every reminder (`reminders.ts`, `alerts.rs`). In phase 3 it also keeps a Reminders list called "Jot"
in step (EventKit, via a small Rust/Swift addition): each open to-do with a time becomes a reminder with an
alert at the right moment (1 hour before, `nudge`, etc.), and is removed when ticked or deleted in Jot.
iCloud carries the list to the iPhone, Watch and lock screen, with real notifications, no server and no cost.
- Limits: it updates **only while Jot.app runs on the Mac** (it usually does). A to-do given a time on the
  phone gets its reminder once the Mac has seen it. Ticking it in Apple Reminders doesn't tick it in Jot
  at first (a later step could read that back).
- Needs Reminders permission on the Mac and iCloud Reminders on, which you likely already have.

**Alternatives considered:**
- *Calendar subscription*: the Mac writes an `.ics` file with alarms into Dropbox and you subscribe on the
  iPhone through a Dropbox shared link. No Reminders code, but the link is public to anyone who has it
  (to-do titles and times), iOS refreshes subscribed calendars only every so often, and it drops their
  alerts by default. Not recommended.
- *Morning digest via a Shortcuts automation* (daily at 8:00: read `todos.md`, show today's list). Free
  and private, but no exact-time reminders.
- *Nothing on the phone*: the Mac keeps notifying, as today.

The phone app still shows due and overdue chips, and sets its **app badge** to the overdue count whenever
it's opened.

---

## 6. The front end on a phone

Unchanged from the server plan, and already built for phases 1–2 in `src/mobile/`: tabs (Today, To-dos,
Notes, Meetings), notes open full screen, a date sheet, + capture, a sync dot. See `mockups/phone.html`.
Full editing later uses the same CodeMirror editor with a keyboard bar.

iOS web app limits, as before: install only from Safari → Add to Home Screen; no background sync; storage
can be cleared under pressure (the copy in Dropbox is the truth, so only unsynced edits are at risk;
`navigator.storage.persist()` is requested); **can't be a share-sheet target**.

**Quick capture from the share sheet, Siri, Action button.** Without a server, the "Add to Jot" Shortcut
writes to Dropbox itself. It saves each capture as its own small file, `inbox/2026-11-25 14-03-22.md`, so
it never touches `todos.md` and can't clash with anything. Jot (on the Mac or the phone, whichever opens
first) turns inbox files into to-dos or notes and removes them. The Shortcut uses Shortcuts' own Dropbox
actions if they still offer "save to Dropbox" (to check at build time), or the Dropbox upload API with its
own token. Needs a small change in Jot to read `inbox/`.

---

## 7. Hosting, domain, deploys, backups

- **Hosting the web app:** static files only, free: Cloudflare Pages, GitHub Pages or Netlify. HTTPS is
  included. Register its address as the OAuth redirect in the Dropbox app settings.
- **Domain:** optional now. A free `*.pages.dev` address is fine because there's no sign-in to protect and no
  server. But an installed web app is tied to its address (its storage and its Dropbox sign-in), so whichever
  address you pick, keep it. A custom domain is about $10–12 a year if you want one.
- **Deploys:** `vite build --config vite.phone.config.ts` then upload `dist-phone/`, by hand
  (`npx wrangler pages deploy dist-phone` or the host's CLI). Nothing deploys on its own.
- **Backups:**
  1. Dropbox keeps **30 days of version history** and deleted files on Basic (more on paid plans):
     any note can be rolled back from dropbox.com.
  2. The Mac folder is a full copy, in Time Machine.
  3. Optional: a daily git commit of the folder on the Mac for long-term history.

---

## 8. What's built (uncommitted)

| Piece | What it does |
|---|---|
| `src/cloud/dropbox.ts` | Dropbox sign-in (OAuth PKCE, refresh token kept on the phone), list/continue with a cursor, download, upload naming the revision (refused on a clash), delete, picture links; lists the spaces. |
| `src/cloud/replica.ts` | The phone's copy: per-file revisions plus a cursor, changes kept on the phone until Dropbox has them, merge-and-retry when an upload is refused. Waits for the whole first download; afterwards shows what it has after 4 s. |
| `src/cloud/conflicts.ts` | The Mac's side: merges Dropbox's conflicted copies back in (union, Mac wins) and files `inbox/` captures; wraps the Mac's folder (`src/folder.ts`). |
| `src/cloud/files.ts`, `src/cloud/phone.ts` | Which files sync, merging; which space the phone shows. |
| `src/mobile/`, `phone/`, `vite.phone.config.ts` | The phone screens ("Connect Dropbox", space switcher, Today, To-dos, Notes, Meetings, capture), the PWA shell, and a local Dropbox stand-in for development. |
| `scripts/check-cloud.ts` | 22 checks: offline edits, reopening offline, both sides changing, a lost upload race, notes added and deleted, conflicted copies, the inbox. |

Removed: the Worker (`cloud/`), the bridge, the "Cloud sync…" palette item, the `jot:saved` event.

Tried end to end with the stand-in: connect, first download (~200 files), ticking a to-do on the phone
lands in the file, a to-do added to the file shows on the phone. **Not yet tried:** real Dropbox (CORS,
headers, error shapes), sign-in inside a Home Screen app, an iPhone.

---|---|
| `src/mobile/`, `phone/`, `vite.phone.config.ts` | **Keep.** Only the sign-in screen ("Connect Dropbox") is new. |
| `src/cloud/files.ts` (which files sync, `mergeFiles`, normalising ids) | **Keep** as is. |
| `src/cloud/replica.ts` (offline copy, pending, merge-and-retry) | **Keep the shape; change the back end.** Its `Remote` assumes one version number for the whole space; it becomes per-file revisions plus a Dropbox cursor. About a day's work, and `check-cloud` moves with it. |
| `src/cloud/remote.ts` | **Replace** with `dropbox.ts` (OAuth PKCE, list/continue/longpoll, download, upload with rev). |
| `cloud/` (the Worker), `src/cloud/bridge.ts`, `src/cloud/CloudSetup.tsx`, the "Cloud sync…" palette item and the `jot:saved` line in `useData.ts` | **Remove**: Dropbox's Mac app does the bridge's job. (`jot:folder-changed` in `useData.ts` stays, the phone uses it.) |

---

## 9. Cost

| Item | Monthly |
|---|---|
| Dropbox Basic (2 GB; you use ~1 MB) | $0 |
| Static hosting (Cloudflare Pages / GitHub Pages) | $0 |
| Dropbox API app | $0 |
| Apple Reminders via iCloud | $0 |
| Domain (optional) | ~$0.90 |
| **Total** | **$0** (≈ $1 with a domain) |

Check: Dropbox Basic allows **3 devices** running the Dropbox app. The Mac counts; the web app doesn't
(it uses the API, not the Dropbox app). If you already have 3 devices linked, one has to go, or it's
Dropbox Plus (~$12/month), at which point the server plan is cheaper.

---

## 10. Phased rollout

**Phase 0: groundwork (an hour, mostly you).** Create the Dropbox app, then move the Personal space into `~/Dropbox/Apps/Jot/Personal` (§2, "Moving a space");
mark it Available offline; use the Mac app for a day to make sure nothing odd happens (Dropbox temp files,
conflicted copies). Create the Dropbox app (App folder). Deploy a "Connect Dropbox" test page and check that
the OAuth round trip works inside an installed Home Screen app.

**Phase 1+2: phone reading, ticking off, capture. Built** (§8); what's left is trying it against real
Dropbox and on the iPhone, and fixing what that turns up.

**Phase 3: reminders on the phone (1–2 sessions).** Mac app keeps an Apple Reminders list "Jot" in step
with timed to-dos. App badge on the phone.

**Phase 4: full editing (3–4 sessions).** Editor and keyboard bar on the phone, photos into `attachments/`,
diff3 body merge and "never lose the losing text", long-press menus, swipes.

**Phase 5: more (as wanted).** A Work space (if allowed), live updates with longpoll, an iPad layout.

---

## 11. Decisions still open

1. **Delete the server code already built** (`cloud/`, `bridge.ts`, the Cloud sync palette item)? Recommended yes, in the same change as
   the Dropbox back end; nothing of it is committed.
2. **Reminders on the phone:** Apple Reminders mirror from the Mac (recommended), a morning digest
   Shortcut, or Mac-only notifications.
3. **Hosting address:** free `*.pages.dev` (fine now there's nothing to protect) or a domain; either way,
   pick once.
4. **Which spaces sync:** Personal only by default; Work stays out of Dropbox and so off the phone.
5. **Where the 157 Notion notes go:** which space they belong to (some collections look work-related),
   and whether to import into the current folder now (it moves with the space later) or wait for phase 0.
6. **Dropbox device limit:** how many devices already run Dropbox on your account (Basic allows 3).

---

## Appendix: the server plan this replaces

A Cloudflare Worker with one Durable Object per space, sign-in through Cloudflare Access, and a sync bridge in
the Mac app; ≈ $1/month for a domain. It had push reminders, a share-sheet capture endpoint, atomic
multi-file writes and no conflicted copies. It cost running a server of our own, which is what you chose to
avoid. The full write-up is in `plans/web-app-spec.md` (now marked as superseded) and the code is uncommitted
in the repo (§8).
