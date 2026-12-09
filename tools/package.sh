#!/bin/sh
# Zips the extension (everything in extension/) for the Chrome Web Store,
# into dist/karaoke-night-<version>.zip (the version comes from
# extension/manifest.json).
#
#   sh tools/package.sh

set -e
cd "$(dirname "$0")/.."

# Every language's messages are complete and well formed
node tools/check-locales.mjs

version=$(node -p "require('./extension/manifest.json').version")
zip="$PWD/dist/karaoke-night-$version.zip"

mkdir -p dist
rm -f "$zip"
(cd extension && zip -r -q -X "$zip" . -x '*.DS_Store')

echo "Wrote dist/karaoke-night-$version.zip ($(du -h "$zip" | cut -f1 | tr -d ' '))"
