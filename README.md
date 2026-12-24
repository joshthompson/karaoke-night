# Karaoke Night (for YouTube) 🎤

Turn YouTube into a karaoke machine for your living room.

![Pixel animals having karaoke night: a cat runs the Karaoke Controls on a laptop, a projector shows the song on the wall, a bear sings, and the rest sing along from the sofa](extension/assets/setup/room.png)

Karaoke Night (for YouTube) is a Chrome extension for hosting karaoke at home ([website](https://joshthompson.github.io/karaoke-night/)). One screen is for whoever's running the night: search for songs, line them up and decide who's singing. The other screen (a projector, a TV or a second monitor) shows each song full screen for everyone to sing along to, and moves on to the next one by itself.

## What it does

- **A queue for the whole night.** Add songs, pick who's singing each one, drag them into order, and use **Mix up singers** so everyone gets a turn.
- **Singers with their own pixel animals.** Everyone you add gets a little singing animal. **Everyone** is always there for songs the whole room sings together, and duets work too.
- **Change the key and speed.** Song too high? Drop it a couple of semitones. Too fast? Slow it down. Do it when you add the song, or while it's playing.
- **A Player for the big screen.** Each song plays full screen with nothing in the way of the words. An intro card shows who's up (pausing pauses it too, mid-announcement), and a bar along the top shows who's next. Between songs, there's a little pixel-art stage.
- **Or just one screen.** Start with **Single screen mode** and the songs fill the screen, with Karaoke Controls in a panel that slides out beside them. Guests walk up, open the panel, find a song and pick themselves, and the panel tucks itself away again once nobody's using it.
- **Karaoke Controls to run it all.** Search, the queue, controls, volume, a small preview of the big screen, and light and dark themes. They work on a big screen, a laptop or a phone-sized window.
- **Stats.** Who's sung most, the busiest moments of the night, the most sung songs and a few awards, for this session and all time.
- **Add songs from anywhere on YouTube.** Choose **Add to karaoke** from any video's **⋮** menu.

## Installing

Install it from the [Chrome Web Store](https://chromewebstore.google.com/detail/aldjnjfppicbnnoekcadknceoafeaaik), then pin it: click the puzzle piece in Chrome's toolbar, then the pin next to **Karaoke Night (for YouTube)**.

### Loading it from this folder (for development)

1. Download this project (**Code › Download ZIP** on GitHub, then unzip it), or clone it.
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the project's `extension` folder (the one with `manifest.json` in it).
5. Pin the extension: click the puzzle piece in Chrome's toolbar, then the pin next to **Karaoke Night (for YouTube)**.

To update it later, get the new files and click the reload button on the extension's card in `chrome://extensions`. Then refresh any YouTube tabs you have open.

## Setting up for a karaoke night

The extension has a friendly, illustrated guide: click the extension's icon and choose **How to set up**. Here's the short version.

| | Screen 1: control | Screen 2: display |
|---|---|---|
| **What** | Karaoke Controls | The Player |
| **Where** | Your laptop or computer | A projector, TV or second monitor |
| **For** | Searching, queueing, play, pause, skip, key and speed | Showing the song and playing the music |

1. **Plug in the big screen** and set it to *extend* your desktop, not mirror it. On a Mac, use System Settings › Displays. On Windows, press `Windows` + `P` and choose **Extend**.
2. **Open Karaoke Controls.** Click the extension's icon and choose **Start karaoke**, or click the **Karaoke** button at the top of YouTube.
3. **Open the Player.** Press **Open Player Window** in Karaoke Controls. Drag the new window onto the big screen, then press its **full screen** button (move the mouse to see it). Click it once, so the browser lets it play sound and change keys.
4. **Add your singers** in the **Singers** tab of Karaoke Controls.
5. **Queue songs and sing!** Search on the left; the **Karaoke** button finds karaoke versions.

Both screens need to be on the same computer: they talk to each other inside Chrome. Karaoke Controls are silent; all the sound comes from the Player, so plug the speakers into whatever plays it.

### Single screen mode

A TV on its own, or a laptop everyone gathers round: click the extension's icon and choose **Single screen mode** (or press **Single screen mode** in Karaoke Controls, before opening the Player). The song fills the screen, and Karaoke Controls slide out beside it, with the song shrinking to make room rather than being covered.

- Move the mouse (or touch the screen) for the bar: play and pause, skip, full screen, and the panel button at the end, which slides Karaoke Controls out (and back in, from the same spot). It stays up with no song on, and while the panel's open.
- Drag the panel's edge to make it wider or narrower (double-click it for the usual width). It remembers.
- Adding a song starts with who's singing; speed, key and lyrics are tucked under **Speed, key and lyrics**. Once it's added, the screen says when they're on, and the panel shows the queue with their song in it.
- After a minute with nobody using it, the panel closes and starts afresh.
- Skipping asks first, as anyone walking past could press it.
- Song requests show along the top of the screen as they come in.
- Keys: `Space` play and pause, `N` skip, `/` search, `Q` the queue, `Esc` close the panel.
- **Exit** at the bottom of the panel leaves single screen mode: this screen becomes Karaoke Controls (it asks first if a song's on). **Open Player Window** there carries on with the song from where it got to, and **End night** is there too. **Theme** (light or dark) is in the settings.

## Using Karaoke Controls

- **Search** (left): type a song or artist, or paste a YouTube link. Click a result to add it, then pick who's singing and set the speed and key. Before you search, there are songs you've sung before and popular karaoke tracks.
- **Queue** (middle): the song that's on, then everything after it. Drag to reorder, or use the buttons on each row to move a song up, play it next or remove it. Each song shows roughly how long until it's on.
- **History**: everything that's been sung. Queue a song again, or remove it.
- **Singers**: add, rename and remove singers, and click someone's animal to give them a new one. It also shows how many songs each person has queued and sung.
- **Stats**: this session and all time, with charts.
- **Now playing** (right): a muted preview of the big screen, play and pause (or tap the preview), restart, skip, the song's speed and key, the volume, and settings for the intro card (and how it looks: its **Card theme**) and the up next bar.

The **Card theme** is Automatic to start with: Valentine's Day's card on 14 February, Pride's through June, Halloween's through October, Christmas's from 1 to 26 December, New Year's Eve's on 31 December and 1 January, and the classic Karaoke Night card the rest of the year. Any of them can be picked all year. There's also Blue Screen, Stage and Festival, and you can add your own as a .zip file: see [Make a card theme](https://joshthompson.github.io/karaoke-night/themes.html), which has a prompt for an AI agent to help.

On a smaller window Karaoke Controls pack into two columns, and in a narrow one the panels become tabs along the bottom.

## Adverts and YouTube Premium

Without YouTube Premium, YouTube may play adverts on the Player, usually as each song starts. Karaoke Night waits for the advert to finish before starting the song, but someone has to press **Skip** on the big screen itself. Karaoke Controls can't skip adverts, and the queue's wait times don't know about them. For a smooth night with no interruptions, we suggest YouTube Premium.

## Troubleshooting

- **The key won't change, or there's no sound.** Click once anywhere on the Player. Browsers can hold back sound and audio effects until a page has been clicked.
- **A Refresh button appears at the top of YouTube.** The extension was reloaded or updated. Refresh the tab.
- **A song was skipped, saying YouTube can't play it.** The video's been deleted or made private, or it's blocked where you are, or YouTube's player gave up on it. If two songs in a row won't play, the Player stops skipping and waits for you: it's probably YouTube itself (check the Player window, and that you're online), so press **Next** to try the next song.
- **The Player got closed.** Press **Open Player Window** in Karaoke Controls again. It carries on with the queue.
- **The preview in Karaoke Controls shows something different from the big screen.** Give it a moment: it catches up by itself (adverts can put it out for a few seconds).

## For developers

There's no build step: the extension runs straight from the files in `extension/`.

```
extension/      The extension (Manifest V3): load this folder unpacked
  manifest.json
  _locales/     Its text in each language (messages.json)
  locales/      Languages Chrome doesn't support for extensions (Welsh)
  scripts/      JavaScript modules (views/ for Karaoke Controls' parts)
  styles/       CSS
  assets/       Pictures the extension shows
  icons/        The extension's icons
  popup.html    The toolbar popup
  setup.html    The setup guide
site/           The website (GitHub Pages)
store/          Chrome Web Store screenshots, promo tiles and description, in each language (store/<language>/)
tests/          Checks the extension against live YouTube (not part of the extension)
tools/          Build, publishing and art scripts (not part of the extension)
```

In `extension/scripts/`:

- `init.js` loads `youtube.mjs` on youtube.com, which sets up everything else.
- `views/kiosk.mjs`: Karaoke Controls (called the kiosk in the code). `player.mjs`: the Player. `one-screen.mjs`: one screen, where the Player's tab builds Karaoke Controls as a drawer beside the song (`#ytkn-one`).
- Karaoke Controls and the Player talk through `chrome.storage.local` (`queue.mjs`, `state.mjs`, `history.mjs`, `player-link.mjs`).
- `pitch.mjs` changes the key with Web Audio, using the SoundTouch audio worklet in `vendor/`. `jingle.mjs` plays the title card's fanfare, also made with Web Audio.
- `pixel-animals.mjs` draws the animals from a number (the seed), so the same seed always draws the same animal.
- `svg.mjs` has the logo, a pixel-art mic, as a grid of pixels. The icons are drawn from the same grid.
- `i18n.mjs` gets the text in the browser's language from `_locales/` (Chrome's own extension localisation), or in the language picked from the popup's language menu (bottom left). The menu lists the languages in `languages.mjs`, including those in `locales/` that Chrome can't use itself. `pnpm check:locales` checks every language has all of English's messages and is in that list, and the build runs it too.

The pixel art is drawn by code. To redraw it after a change, run these with Node:

```sh
node tools/make-stage-art.mjs        # extension/assets/singing-animals.png
node tools/make-empty-stage-art.mjs  # extension/assets/empty-stage.png
node tools/make-setup-art.mjs        # extension/assets/setup/*.png
node tools/make-title-art.mjs        # extension/assets/title-card.png
node tools/make-icons.mjs            # extension/icons/icon-*.png and extension/assets/logo.png
```

The website (https://joshthompson.github.io/karaoke-night/) is plain HTML in `site/`. `tools/build-site.sh` puts it together with the pictures it shares with the extension, and `.github/workflows/pages.yml` publishes it to GitHub Pages when it changes. `tools/package.sh` zips `extension/` for the Chrome Web Store, and `store/` has the store's screenshots and promo tile.

Both builds have pnpm (or npm) scripts, which need nothing installed:

```sh
pnpm build         # the store zip: dist/karaoke-night-<version>.zip
pnpm build:site    # the website, in dist/site
pnpm preview:site  # builds the website and serves it at http://localhost:8000
```

Raise `version` in `extension/manifest.json` before building a zip for a store update: the store won't take the same version twice.

Card themes: the ones that come with the extension are in `extension/themes/`, each drawn by its `tools/themes/<id>/make-art.mjs`, and the guide to making one is the website's `site/themes.html` (its example is `site/themes/neon-sign/`). `node tools/theme-zip.mjs <folder>` zips a theme's folder into `dist/themes/`. To see a theme's card without YouTube, serve the repo's root and open `tools/store-screenshots/title-card.html?themeZip=/dist/themes/<id>.zip` (or `?cardTheme=<id>` for a built-in one, and `&last` for the last song); `playlist-cover.html` does the same for its cover.

The store's screenshots are made from the extension itself, in every language in `extension/_locales/`, into `store/<language>/`. Its promo tiles (small and marquee) are made once, into `store/general/`, for every language: the store can't have them in each language, so they have no words but the name (`node tools/make-store-screenshots.mjs general` makes just those). Make them again after changing how Karaoke Controls or the title card look, or the words around them (in `tools/store-screenshots/captions.json`). It needs Google Chrome, and never touches YouTube: the songs and singers are made up.

```sh
pnpm store:pictures         # every language
pnpm store:pictures de fr   # just these
```

`tests/` checks the extension still works on live YouTube, which can change (or try a change out on some visitors) at any time. It runs twice a day on GitHub and opens an issue when something breaks. To run it yourself: `pnpm test:youtube:setup` once, then `pnpm test:youtube`. See [tests/README.md](tests/README.md).

## Credits

Made by Josh Thompson. Key changes use [SoundTouchJS](https://github.com/cutterbl/SoundTouchJS) (MPL-2.0). The card themes' lettering is [Pixelify Sans](https://github.com/eifetx/Pixelify-Sans), [VT323](https://github.com/phoikoi/VT323), [Silkscreen](https://github.com/googlefonts/silkscreen), [Creepster](https://fonts.google.com/specimen/Creepster), [Limelight](https://fonts.google.com/specimen/Limelight) and [Fredoka](https://github.com/hafontia/Fredoka-One), under the SIL Open Font License (each theme's `assets/fonts/` has its licence). The Scoop Busaroke card theme (`tools/themes/scoop-busaroke/`, to add as a .zip) has the [Scoop Bus Run Club](https://scoopbus.run)'s own art and lettering, from its website and its run game.

Having fun? [Buy me a coffee](https://buymeacoffee.com/joshandalisa) to say thanks!

## For home use

Karaoke Night is made for parties at home with friends and family. Karaoke in a bar, at a venue or at a paid event needs licences to play music in public, and YouTube's terms only allow personal use.

Karaoke Night (for YouTube) is an independent project. It isn't made or endorsed by YouTube or Google.
