# Jot

A calm Mac app for to-dos, meeting notes and written notes, kept as plain markdown files you own.

![To-dos grouped by tag](docs/screenshots/todos.png)

- **To-dos**: one list. Add dates, priorities and `#tags`. The soonest come to the top and ticked ones go to the Logbook.
- **Meetings and 1:1s**: one running page per meeting, newest first, with recurring schedules and templates.
- **Notes**: written notes in nested folders, with `#tags`, links, pictures and tables.
- **Today, People and What I Did** gather what's due, who you meet and what you've finished.
- **Spaces**: separate folders for work and personal use, each with only the features it needs.
- **Quick capture**: ⌃⌥J from anywhere, plus a menu bar icon that brings Jot back.

![A recurring meeting](docs/screenshots/meetings.png)

![A note](docs/screenshots/note.png)

Everything lives in `~/Documents/Jot` as markdown (`todos.md`, `notes/`, `pages/`, `people/`), so it syncs with iCloud
and opens in any editor. See [PRODUCT.md](PRODUCT.md) for the product brief.

## Install

1. Download `Jot-x.y.z.dmg` from [Releases](https://github.com/caldvs/jot/releases) and drag **Jot** to **Applications**.
2. The build isn't notarized, so the first time you open it, choose **System Settings → Privacy & Security → Open
   Anyway**. Or run `xattr -dr com.apple.quarantine /Applications/Jot.app`.

Requires an Apple Silicon Mac.

## Develop

```bash
npm install
npm run dev:app   # "Jot Dev" window with live reload, on ./dev-folder
npm run dev       # the same UI in a browser at localhost:5181
npm test          # type check + checks
```

Rust must be on your PATH (`export PATH="$HOME/.cargo/bin:$PATH"`). To build and install:

```bash
npm run tauri build -- --bundles app
ditto src-tauri/target/release/bundle/macos/Jot.app /Applications/Jot.app
```

To release, bump `version` in `src-tauri/tauri.conf.json`, then run `./scripts/release.sh --publish`.
