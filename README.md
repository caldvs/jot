# Jot

A calm Mac app for to-dos, meeting notes and written notes, kept as plain markdown files you own.

![A team sync with a scratch pad attached](docs/screenshots/meetings.png)

**The best bits**

- **Scratch pad and whiteboards**: press ⌃⌥N in any app, even mid-call, and a big floating pad opens to type into.
  Save it into a meeting (today's, a 1:1, a recurring one) and it's attached to that day. Add a whiteboard to any
  meeting or note to sketch a flow while you talk. Both show under the meeting's notes, and every one is also kept in
  Scratches and Whiteboards.

![A whiteboard attached to a design crit](docs/screenshots/whiteboard.png)

- **What I Did**: everything you finished over a day, week, month or quarter: ticked to-dos, meetings with what they
  decided, and the notes you wrote. Copy it in one click to paste into a stand-up or weekly update. Any note or meeting
  copies as a tidy summary too, formatted when pasted into Teams.

![What I Did this week](docs/screenshots/done.png)

**And the rest**

- **To-dos**: one list. Add dates, priorities and `#tags`. The soonest come to the top and ticked ones go to the Logbook.
- **Meetings and 1:1s**: one running page per meeting, newest first, with recurring schedules and templates.
- **Notes**: written notes in nested folders, with `#tags`, links, pictures and tables.
- **Today and People** gather what's due today and who you meet.
- **Spaces**: separate folders for work and personal use, each with only the features it needs.
- **Quick capture**: ⌃⌥J from anywhere, plus a menu bar icon that brings Jot back.

![To-dos grouped by tag](docs/screenshots/todos.png)

![A note](docs/screenshots/note.png)

Everything lives in `~/Documents/Jot` as markdown (`todos.md`, `notes/`, `pages/`, `people/`, `scratch/`, `whiteboards/`), so it syncs with iCloud
and opens in any editor. See [PRODUCT.md](PRODUCT.md) for the product brief.

## Install

1. Download `Jot-x.y.z.dmg` from [Releases](https://github.com/caldvs/jot/releases) and drag **Jot** to **Applications**.
2. The build isn't notarized, so the first time you open it, choose **System Settings → Privacy & Security → Open
   Anyway**. Or run `xattr -dr com.apple.quarantine /Applications/Jot.app`.
3. After that Jot updates itself. It offers each new version as it's released, or use **Jot → Check for Updates…**.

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

To release, bump `version` in `src-tauri/tauri.conf.json`, then run `./scripts/release.sh --publish notes.md`
(the notes are optional, and show in Jot's update dialog). Updates are signed with the key in `~/.tauri/jot.key`.
