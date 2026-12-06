# Jot: notes for agents

Light notes and todos app: Vite + React + TypeScript + CodeMirror, shipped as a macOS app with Tauri 2.
Product brief: PRODUCT.md. Development commands: README.md.

## Running it while you work
- Start the desktop app with `npm run dev:app`, never plain `npm run tauri dev`. dev:app builds **Jot Dev**
  (`app.jot.dev`, its own settings, data in `./dev-folder`), so it can't be mixed up with the installed Jot.
- Run **one** Jot at a time. While Jot Dev is running, don't open the installed `/Applications/Jot.app`.
- To stop Jot Dev, stop its background task or process. Don't `osascript … quit` it by app id.
- Vite HMR sometimes can't Fast Refresh ("Could not Fast Refresh"), and the Jot Dev window then keeps stale code.
  After edits like that, restart dev:app before saying a change is visible.
- `npm run dev` serves the same UI in a browser at localhost:5181 (`.claude/launch.json` → preview `jot`). The dev
  server stands in for the Rust side and reads and writes `./dev-folder` (vite.config.ts). This is the quickest way to check UI.
- The installed app keeps its notes in `~/Documents/Jot`: those are the user's real notes. Don't write test data there.
  `dev-folder/`, `notes-personal/` and `notes-work/` are local test folders (gitignored).

## Checking changes
- `npm test`: `tsc --noEmit` plus every `scripts/check-*.ts` (bundled with esbuild and run with node). Run one
  check with `npm run check -- pages`. A new check is just a new `scripts/check-<name>.ts`; check.mjs finds it.
- Changes to the file format (format.ts, merge.ts) need a round-trip case in check-format or check-pages.
- **Component gallery:** with `npm run dev` running, go to localhost:5181/gallery.html (`src/gallery/`). Every
  component runs live on its own made-up data (`sample.ts`). When you add or change a component, add or update its
  story in `Gallery.tsx`. The gallery is dev-only and not part of the build.

## How it fits together
- **Data is plain markdown in a folder.** The header comment of `src/format.ts` is the reference for the layout:
  - `todos.md`
  - `notes/` (one-off meetings)
  - `pages/` (Notes, with folders as directories and `_collection.md`)
  - `recurring/` (regular meetings and 1:1s, one file per date)
  - `people/`
  - `attachments/`
  - `.jot/`
- `toFiles` and `fromFiles` in format.ts turn data into files and back. Front-matter keys Jot doesn't know are kept
  (`meta`). People edit these files in other apps too, so never drop what you don't understand.
- `useData.ts` loads the folder, saves 400 ms after changes, and merges outside edits (`merge.ts`). It only ever writes
  the files `isJotFile` matches. Anything else in the folder is left alone.
- `folder.ts` is the folder interface. In the Mac app it's Tauri commands in `src-tauri/src/lib.rs` (read/write the
  folder, the folder picker, spaces, images). In the browser it's the dev server.
- `store.ts` holds the types (`Data`, `Todo`, `Note`, `Collection`, `Person`, `Space`).
  - A note's `collection` is a folder id. `TOP` (`'_top'`, folders.ts) means a note in Notes with no folder.
  - A note with no collection is a meeting.
  - A note with `entries` is recurring.
- **Spaces:** each folder Jot knows is a space with its own `.jot/space.json` (colour, icon, `hide`).
  - The work-only parts can be turned off per space: meetings, people, What I Did, logbook and templates
    (`FEATURES` and `shows()` in store.ts; the switches are in the space settings in `Spaces.tsx`).
  - Anything new that only makes sense at work should go behind `shows()` as well.
- Views are `App.tsx` plus `*View.tsx`. Navigation goes through `places.ts`, and ⌘K is `Palette.tsx`. The editor is
  CodeMirror: `MarkdownEditor.tsx`, `liveMarkdown.ts` and the editor helpers.
- Styles: `styles.css` and `spaces.css`. Light theme only, and it should feel like a Mac app (see PRODUCT.md).

## Style
- Comments and UI text are plain English, short sentences, British spelling ("colour").
- Comments say what something is for and why, the way the existing header comments do.
- In the UI, prefer words over jargon ("Notes in no folder", not "uncategorised").

## Toolchain quirks
- `cargo` isn't on PATH by default: prefix Tauri commands with `PATH="$HOME/.cargo/bin:$PATH"`.
  (`scripts/release.sh` does this itself.)
- The GitHub repo is **caldvs/jot** (renamed from caldvs/todos; GitHub redirects the old name).
- Light theme only; no dark mode.

## Build and install locally
```bash
PATH="$HOME/.cargo/bin:$PATH" npm run tauri build -- --bundles app
ditto src-tauri/target/release/bundle/macos/Jot.app /Applications/Jot.app
```
The user usually runs these two commands themselves. Only rebuild the installed app when asked.

## Packaging and releases
- Version: `"version"` in `src-tauri/tauri.conf.json`. Bump it before a release.
- `./scripts/release.sh`:
  - runs the Tauri build (`--bundles app` only);
  - re-signs `Jot.app` with the first Apple Development identity (ad hoc if there is none);
  - writes `dist-release/Jot-<version>.dmg` (a drag-to-Applications layout made with `hdiutil`) and a `.zip` (made
    with `ditto`). `dist-release/` is gitignored;
  - writes the update: `Jot-<version>.app.tar.gz` (the signed app), its `.sig` (signed with the updater key) and
    `latest.json` (version, notes, signature, download address).
- The DMG is deliberately not built with Tauri's `dmg` bundle target: that drives Finder through AppleScript, which
  is unreliable from scripts and agents.
- `./scripts/release.sh --publish [notes.md]` also runs `gh release create v<version>` on caldvs/jot with all of
  those and the release notes. Publishing is outward-facing, so get the user's go-ahead first.
- **Updates** (`src-tauri/src/updates.rs`, tauri-plugin-updater): installed copies read
  `github.com/caldvs/jot/releases/latest/download/latest.json` a few seconds after launch and daily, and from
  Jot → Check for Updates…. They ask, then install and restart. Jot Dev never checks.
  - The private key is `~/.tauri/jot.key` (no password; or `TAURI_SIGNING_PRIVATE_KEY`). Its public half is
    `plugins.updater.pubkey` in tauri.conf.json. Losing the key means installed copies can't take updates.
  - `createUpdaterArtifacts` is left off on purpose: with it on, every `tauri build` needs the key. release.sh packs
    and signs the update itself, after the codesign, so the update carries the signed app.
  - An update is only offered when its version is higher, so every release needs a version bump.
- After publishing, check it: `gh release download v<version> -R caldvs/jot -p "*.dmg"` and compare
  `shasum -a 256` with the local DMG.
- Not notarized: there's no Developer ID certificate, only Apple Development. Other Macs need System Settings →
  Privacy & Security → **Open Anyway** once (documented in the README). Notarizing would need a paid Apple Developer
  account, a Developer ID cert and `notarytool`.
- The repo is public (it was private until 6 December 2026), so releases and the update feed need no sign-in. The build is
  Apple Silicon (arm64) only.
- Sibling apps with the same release setup: Murmur (`~/Developer/murmur`) and Stash (`~/Developer/stash`).
