# Jot: notes for agents

Light notes and todos app: Vite + React + TypeScript + CodeMirror, shipped as a macOS app with Tauri 2.
Product brief: PRODUCT.md. Development commands: README.md.

## Toolchain quirks
- `cargo` isn't on PATH by default: prefix Tauri commands with `PATH="$HOME/.cargo/bin:$PATH"`.
  (`scripts/release.sh` does this itself.)
- The GitHub repo is **caldvs/todos** (Jot replaced the old Todos app), not caldvs/jot.
- Light theme only; no dark mode.

## Build and install locally
```bash
PATH="$HOME/.cargo/bin:$PATH" npm run tauri build -- --bundles app
ditto src-tauri/target/release/bundle/macos/Jot.app /Applications/Jot.app
```
The user usually runs these two commands themselves.

## Packaging and releases
- Version: `"version"` in `src-tauri/tauri.conf.json`. Bump it before a release.
- `./scripts/release.sh` runs the Tauri build (`--bundles app` only), re-signs `Jot.app` with the first Apple
  Development identity (ad hoc if there is none), then writes `dist-release/Jot-<version>.dmg` (drag-to-Applications
  layout made with `hdiutil`) and a `.zip` (made with `ditto`). `dist-release/` is gitignored.
- The DMG is deliberately not built with Tauri's `dmg` bundle target: that drives Finder through AppleScript, which
  is unreliable from scripts and agents.
- `./scripts/release.sh --publish` also runs `gh release create v<version>` on caldvs/todos with both files and
  release notes. Publishing is outward-facing, so get the user's go-ahead first.
- After publishing, check it: `gh release download v<version> -R caldvs/todos -p "*.dmg"` and compare
  `shasum -a 256` with the local DMG.
- Not notarized: there's no Developer ID certificate, only Apple Development. Other Macs need System Settings →
  Privacy & Security → **Open Anyway** once (documented in the README). Notarizing would need a paid Apple Developer
  account, a Developer ID cert and `notarytool`.
- The repo is private, so downloading a release needs GitHub access. The build is Apple Silicon (arm64) only.
- Sibling apps with the same release setup: Murmur (`~/Developer/murmur`) and Stash (`~/Developer/stash`).
