#!/bin/zsh
# Builds Jot.app with Tauri and packages it into a drag-to-install DMG (and a zip) in dist-release/.
#   ./scripts/release.sh            build dist-release/Jot-<version>.dmg
#   ./scripts/release.sh --publish  also create a GitHub release with them attached
# Bump "version" in src-tauri/tauri.conf.json first.
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"

VERSION=$(node -p "require('./src-tauri/tauri.conf.json').version")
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
rm -f "$DMG" "$ZIP"
hdiutil create -volname "Jot" -srcfolder "$STAGE" -fs HFS+ -format UDZO -ov "$DMG" >/dev/null
ditto -c -k --keepParent "$APP" "$ZIP"
rm -rf "$STAGE"
echo "Built $DMG ($(du -h "$DMG" | cut -f1)) and $ZIP"

if [[ "${1:-}" == "--publish" ]]; then
  gh release create "v${VERSION}" "$DMG" "$ZIP" --title "Jot ${VERSION}" --notes-file - <<NOTES
Jot is a light notes and todos app for macOS. Your notes are plain markdown files in \`~/Documents/Jot\`.

**Install:** open the DMG, drag Jot to Applications, then follow the first-launch steps in the
[README](https://github.com/caldvs/todos#install-on-another-mac). The build isn't notarized, so macOS asks you to approve it once.

Requires an Apple Silicon Mac.
NOTES
fi
