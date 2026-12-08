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

cp site/*.html site/*.css "$out/"
cp site/images/* "$out/images/"
cp assets/logo.png assets/singing-animals.png assets/bmc-button.svg "$out/images/"
cp assets/setup/room.png assets/setup/kiosk.png assets/setup/display.png assets/setup/advert.png "$out/images/"
cp images/icon-32.png "$out/images/"
# The store's first screenshot is the picture for links shared on social media
cp store/screenshot-1.png "$out/images/"

echo "Wrote $out"
