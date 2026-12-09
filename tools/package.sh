#!/bin/sh
# Zips the extension for the Chrome Web Store, into
# dist/karaoke-night-<version>.zip (the version comes from manifest.json).
# Only what the extension needs goes in: no tools, README or git files.
#
#   sh tools/package.sh

set -e
cd "$(dirname "$0")/.."

# Every language's messages are complete and well formed
node tools/check-locales.mjs

version=$(node -p "require('./manifest.json').version")
zip="dist/karaoke-night-$version.zip"

mkdir -p dist
rm -f "$zip"
# Translations into languages Chrome doesn't support for extensions (see
# chrome.i18n's list of locales) stay out: Chrome would ignore them anyway.
# Welsh (cy) is kept in _locales for when it can be used.
zip -r -q -X "$zip" \
  manifest.json chrome-popup.html setup.html _locales \
  assets images scripts styles \
  -x '*.DS_Store' '_locales/cy/' '_locales/cy/*'

echo "Wrote $zip ($(du -h "$zip" | cut -f1 | tr -d ' '))"
