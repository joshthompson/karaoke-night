#!/bin/sh
# Zips the extension for the Chrome Web Store, into
# dist/karaoke-night-<version>.zip (the version comes from manifest.json).
# Only what the extension needs goes in: no tools, README or git files.
#
#   sh tools/package.sh

set -e
cd "$(dirname "$0")/.."

version=$(node -p "require('./manifest.json').version")
zip="dist/karaoke-night-$version.zip"

mkdir -p dist
rm -f "$zip"
zip -r -q -X "$zip" \
  manifest.json chrome-popup.html setup.html \
  assets images scripts styles \
  -x '*.DS_Store'

echo "Wrote $zip ($(du -h "$zip" | cut -f1 | tr -d ' '))"
