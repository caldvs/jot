# Jot

A light notes and todos app for macOS: meeting notes, 1:1s, to-dos, wins and reference notes in one place.
It's built with React and CodeMirror and runs as a desktop app through Tauri. Notes are plain markdown files in
`~/Documents/Jot`. See [PRODUCT.md](PRODUCT.md) for the product brief.

## Install on another Mac

1. Download `Jot-x.y.z.dmg` from the [Releases page](https://github.com/caldvs/todos/releases).
   While this repo is private, you need to be signed in to GitHub with access to it.
2. Open the DMG and drag **Jot** onto **Applications**.
3. Open Jot. Because the build isn't notarized by Apple, macOS blocks it the first time.
   Go to **System Settings → Privacy & Security**, scroll down to the message about Jot, and click **Open Anyway**.
   You only need to do this once. Alternatively, run this in Terminal:
   ```bash
   xattr -dr com.apple.quarantine /Applications/Jot.app
   ```
4. Allow access to your Documents folder when asked. That's where Jot keeps its notes.

Requires an Apple Silicon Mac.

## Develop

```bash
npm install
npm run dev:app   # "Jot Dev" desktop window with live reload (uses ./dev-folder for data)
npm run dev       # the same UI in a browser at localhost:5181
npm test          # type check + format/behaviour checks
```

The Rust toolchain must be on your PATH (`export PATH="$HOME/.cargo/bin:$PATH"`).

## Build and install from source

```bash
npm run tauri build -- --bundles app
ditto src-tauri/target/release/bundle/macos/Jot.app /Applications/Jot.app
```

## Making a release

```bash
./scripts/release.sh             # builds dist-release/Jot-<version>.dmg and .zip
./scripts/release.sh --publish   # also creates a GitHub release with them attached
```

Bump `version` in `src-tauri/tauri.conf.json` first. Skipping the "Open Anyway" step needs notarization, which
requires a paid Apple Developer account (a Developer ID certificate plus `notarytool`).
