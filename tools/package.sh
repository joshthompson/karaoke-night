#!/bin/sh
# Zips the extension (everything in extension/) for the Chrome Web Store,
# into dist/karaoke-night-<version>.zip (the version comes from
# extension/manifest.json).
#
# The manifest's name starts with "[DEV] ", so the copy loaded unpacked from
# extension/ can be told apart on chrome://extensions. The zip's manifest
# leaves it out.
#
#   sh tools/package.sh

set -e
cd "$(dirname "$0")/.."

# Every language's messages are complete and well formed
node tools/check-locales.mjs

version=$(node -p "require('./extension/manifest.json').version")
zip="$PWD/dist/karaoke-night-$version.zip"

stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
cp -R extension/. "$stage"

# The store's copy is named without "[DEV] ", and must be. Nor does it ask
# for "management": only the unpacked build needs it, to turn the store's
# copy off while it runs (see turnOffStoreCopy in background.mjs)
node -e '
  const fs = require("fs")
  const path = process.argv[1]
  const manifest = JSON.parse(fs.readFileSync(path, "utf8"))
  manifest.name = manifest.name.replace(/^\[DEV\] /, "")
  if (/DEV/.test(manifest.name)) throw new Error(`The manifest is still named "${manifest.name}"`)
  manifest.permissions = manifest.permissions.filter(permission => permission !== "management")
  fs.writeFileSync(path, JSON.stringify(manifest, null, 2) + "\n")
' "$stage/manifest.json"

mkdir -p dist
rm -f "$zip"
(cd "$stage" && zip -r -q -X "$zip" . -x '*.DS_Store')

echo "Wrote dist/karaoke-night-$version.zip ($(du -h "$zip" | cut -f1 | tr -d ' '))"
