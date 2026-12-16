#!/bin/sh
# Puts together the project's web page (GitHub Pages) in dist/site: the
# pages in site/ and their own pictures (site/images/), plus the pixel art
# and icons they share with the extension, copied from where they already
# live so there's only one copy of each in the repo. The Pages workflow
# (.github/workflows/pages.yml) runs this; run it yourself to preview:
#
#   sh tools/build-site.sh && python3 -m http.server -d dist/site

set -e
cd "$(dirname "$0")/.."

out=dist/site
rm -rf "$out"
mkdir -p "$out/images"

cp site/*.html site/*.css site/*.mjs "$out/"
# The extension's own pixel animals, which the home page draws (see home.mjs)
cp extension/scripts/pixel-animals.mjs "$out/"
# The fixes for YouTube's changes the extension fetches (see remote-config.mjs)
cp site/youtube.json "$out/"
cp site/images/* "$out/images/"
# The example card theme, zipped, to download from themes.html
node tools/theme-zip.mjs site/themes/neon-sign "$out/themes/neon-sign.zip"
cp extension/assets/logo.png extension/assets/singing-animals.png extension/assets/empty-stage.png extension/assets/bmc-button.svg "$out/images/"
cp extension/assets/setup/room.png extension/assets/setup/kiosk.png extension/assets/setup/display.png extension/assets/setup/advert.png "$out/images/"
cp extension/icons/icon-32.png "$out/images/"
# The store's first screenshot is the picture for links shared on social media
cp store/en/screenshot-1.png "$out/images/"

echo "Wrote $out"
