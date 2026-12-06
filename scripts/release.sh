#!/bin/zsh
# Builds Jot.app with Tauri and packages it into a drag-to-install DMG (and a zip) in dist-release/, plus the signed
# update that installed copies of Jot download (src-tauri/src/updates.rs).
#   ./scripts/release.sh                       build everything in dist-release/
#   ./scripts/release.sh --publish [notes.md]  also create the GitHub release; installed copies offer the update
# Bump "version" in src-tauri/tauri.conf.json first: Jot only offers a version newer than its own.
# The notes file (markdown, optional) is shown in Jot's update dialog and on the release page.
# Signing the update needs the private key in ~/.tauri/jot.key (or TAURI_SIGNING_PRIVATE_KEY). Back it up: without
# it, installed copies can't take updates.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"

PUBLISH=${1:-}
NOTES_FILE=${2:-}
VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
KEY=${TAURI_SIGNING_PRIVATE_KEY:-$HOME/.tauri/jot.key}
[[ -e "$KEY" || -n "${TAURI_SIGNING_PRIVATE_KEY:-}" ]] || { echo "No update signing key at $KEY" >&2; exit 1; }
if [[ "$PUBLISH" == "--publish" ]] && gh release view "v${VERSION}" -R caldvs/jot >/dev/null 2>&1; then
  echo "v${VERSION} is already released: bump the version in src-tauri/tauri.conf.json." >&2
  exit 1
fi

npm run tauri build -- --bundles app

APP=src-tauri/target/release/bundle/macos/Jot.app
# Sign with the Apple Development identity when there is one (same as local installs); otherwise ad hoc.
IDENTITY=$(security find-identity -v -p codesigning | awk -F'"' '/Apple Development|Developer ID Application/{print $2; exit}')
codesign --force --deep --sign "${IDENTITY:--}" "$APP"
codesign --verify --deep "$APP"

OUT=dist-release
mkdir -p "$OUT"
STAGE=$(mktemp -d)
cp -R "$APP" "$STAGE/"
ln -s /Applications "$STAGE/Applications"

DMG="$OUT/Jot-${VERSION}.dmg"
ZIP="$OUT/Jot-${VERSION}.zip"
UPDATE="$OUT/Jot-${VERSION}.app.tar.gz"
rm -f "$DMG" "$ZIP" "$UPDATE" "$UPDATE.sig" "$OUT/latest.json"
hdiutil create -volname "Jot" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG" >/dev/null
ditto -c -k --keepParent "$APP" "$ZIP"
rm -rf "$STAGE"

# The update: the signed app as a tar.gz, signed again with the updater key, and latest.json pointing at it.
COPYFILE_DISABLE=1 tar -czf "$UPDATE" -C "$(dirname "$APP")" Jot.app
npx tauri signer sign -f "$KEY" -p "${TAURI_SIGNING_PRIVATE_KEY_PASSWORD:-}" "$UPDATE" >/dev/null
NOTES=""
[[ -n "$NOTES_FILE" ]] && NOTES=$(cat "$NOTES_FILE")
VERSION="$VERSION" NOTES="$NOTES" SIG="$(cat "$UPDATE.sig")" node -e '
  const { VERSION: v, NOTES: notes, SIG: signature } = process.env;
  const url = `https://github.com/caldvs/jot/releases/download/v${v}/Jot-${v}.app.tar.gz`;
  const feed = { version: v, notes, pub_date: new Date().toISOString(), platforms: { "darwin-aarch64": { signature, url } } };
  require("fs").writeFileSync("dist-release/latest.json", JSON.stringify(feed, null, 2) + "\n");
'
echo "Built $DMG ($(du -h "$DMG" | cut -f1)), $ZIP and the update ($UPDATE, latest.json)"

if [[ "$PUBLISH" == "--publish" ]]; then
  gh release create "v${VERSION}" "$DMG" "$ZIP" "$UPDATE" "$OUT/latest.json" -R caldvs/jot --title "Jot ${VERSION}" --notes-file - <<NOTES
${NOTES}

Jot is a light notes and todos app for macOS. Your notes are plain markdown files in \`~/Documents/Jot\`.

**Install:** open the DMG, drag Jot to Applications, then follow the first-launch steps in the
[README](https://github.com/caldvs/jot#install). The build isn't notarized, so macOS asks you to approve it once.
After that Jot updates itself: it offers each new version, or use Jot → Check for Updates….

Requires an Apple Silicon Mac.
NOTES
fi
