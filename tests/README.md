# The YouTube check

Karaoke Night is built on YouTube's own pages, and YouTube can change those at any time. It also tries changes out on some visitors before everyone (A/B tests and gradual rollouts), so something can break for some people and not others. This suite checks the extension still works on live YouTube today, and says what broke when it doesn't.

It loads the extension from `../extension` into Chromium, goes to the real youtube.com, and checks everything the extension relies on YouTube for. Nothing is mocked.

## Running it

```sh
pnpm test:youtube:setup    # once: installs Playwright and its Chromium
pnpm test:youtube          # about two minutes
pnpm test:youtube:report   # the full report, with screenshots and traces of any failure
```

From `tests/` itself: `npm run setup`, `npm test`, `npm run report`. Other options:

```sh
YTKN_REPEAT=3 npm test           # every check three times, each as a new visitor
HEADED=1 npm test                # watch it in a browser window
npx playwright test --project=en-US youtube/pages.spec.mjs   # just some checks
```

## What it checks

| Checks | In | What of YouTube's it depends on |
|---|---|---|
| Search finds songs with titles, channels and lengths; pasted links; **Show more** | `data.spec.mjs` | `ytInitialData` in the results page, `ytInitialPlayerResponse` in a watch page, YouTube's internal API (`youtubei/v1/search`) |
| The built-in, seasonal and each language's playlists still exist, with titles, pictures and songs; searching for playlists; long playlists load more | `data.spec.mjs` | The playlist page's data, `youtubei/v1/browse`. (Also catches a playlist's owner deleting it, or making it private) |
| The settings YouTube's API needs can be read | `data.spec.mjs` | `INNERTUBE_CLIENT_VERSION` and friends in the page |
| The Karaoke button sits in YouTube's header and opens Karaoke Controls | `pages.spec.mjs` | `ytd-masthead #end` |
| Videos are read from search results, a video's suggestions and a playlist's page; the video on its own page; live videos are refused | `pages.spec.mjs` | Card elements (`yt-lockup-view-model`…), `ytd-watch-metadata`, live badges |
| **Add to karaoke** / **Start a karaoke session** in the ⋮ menus, at the bottom (or top in a session), fully visible, opening the right video | `pages.spec.mjs` | YouTube's menus (`yt-list-view-model`, `ytd-menu-popup-renderer`) |
| Moving to another video without a reload | `pages.spec.mjs` | YouTube's `yt-navigate` event |
| A whole night: search and queue in Karaoke Controls, open the Player, the intro card holds YouTube's autoplay back, adverts are waited out, the song fills the screen with **nothing of YouTube's on top**, the preview follows, pause, speed, key, skip, and the queue moving on at the end of a song | `karaoke-night.spec.mjs` | `ytd-watch-flexy`, `#movie_player`, its `<video>`, `.ad-showing`, the `ytp-*` overlays |
| A song YouTube can't play is shown as such on the Player and in Karaoke Controls, then skipped; after two in a row the Player waits for the host | `karaoke-night.spec.mjs` | YouTube's error in its player (`.ytp-error`) or in place of it (`ytd-watch-flexy[player-unavailable]`) |
| Karaoke Controls keep their layout (Speed, Key and Delay side by side and clickable, the full-width rows) while YouTube's watch page plays behind them for the preview, through pause, play and moving to the next song | `kiosk-layout.spec.mjs` | YouTube's watch page and its styles, in the same document as Karaoke Controls |

The overlay check doesn't use a list of YouTube's class names: it looks for anything inside YouTube's player that draws on screen. So it catches new overlays YouTube adds that `ytkn-player.css` doesn't hide yet, and names them.

The checks in `data.spec.mjs` and `pages.spec.mjs` run twice: as an American visitor in English (`en-US`) and as a German one (`de-DE`), because YouTube's text, layout and experiments differ by language and country. The whole night runs once, in English.

## Reading the results

Each run writes `reports/summary.md`: what passed and what didn't, in words. Every check ends up as one of these:

- **Broken**: failed every time. YouTube has changed something for everyone (or everyone in that language).
- **Intermittent**: failed for some new visitors and passed for others. Usually YouTube trying a change out on some people, which may soon reach everyone. Run with `YTKN_REPEAT=4` to see how often it happens.
- **Couldn't be checked**: YouTube wouldn't serve the page (its "confirm you're not a bot" check, or a consent page). That's about where the check ran from, not the extension.

Every check records which YouTube it got: the web client's version, the player's build, and the experiments that visitor was in (`youtube-experiments.txt` and `youtube-flags.txt` in the HTML report). To find the experiment behind an intermittent failure, compare the flags of a failing run with a passing one: the flags' names usually say what they change.

## When something breaks

What to do about YouTube changing beyond fixing what broke is in [plan/hardening.md](../plan/hardening.md).


1. Open the report (`pnpm test:youtube:report`, or the **reports** artifact of the GitHub run). Each failure has screenshots of every tab, a Playwright trace you can step through, and, for the data checks, YouTube's raw data from that moment (`ytInitialData.json`, `page.html`), or the card or menu the extension couldn't read.
2. The error says what the extension didn't find, in its words: "A menu opened, but Karaoke Night didn't add its item to it… Open elements: …".
3. Fix the extension, then run the failing check again with `HEADED=1` to watch it.

Checks call the extension's own code (`Search.page()`, `VideoCards.details()`, `Player.item`…) through `support/extension-world.mjs`, so a failure points at the function that broke, not only at what the page looked like.

## Running it on a schedule

### On GitHub

`.github/workflows/youtube-check.yml` runs the suite twice a day (each check twice, as different visitors), on pull requests that change the extension, and by hand from the Actions tab. When a scheduled run finds something broken or intermittent, it opens an issue labelled `youtube-check` with the summary, comments when what's failing changes, and closes the issue when everything passes again.

YouTube trusts GitHub's computers less than yours. If its runs keep coming back "couldn't be checked", run it from your Mac as well.

### On your Mac

`scheduled.sh` runs the suite and shows a notification if anything's wrong. To run it every morning at 9 (when the Mac is awake), save this as `~/Library/LaunchAgents/io.karaoke-night.youtube-check.plist`, with the path to your copy of the project:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>io.karaoke-night.youtube-check</string>
  <key>ProgramArguments</key>
  <array><string>/path/to/karaoke-night/tests/scheduled.sh</string></array>
  <key>StartCalendarInterval</key>
  <dict><key>Hour</key><integer>9</integer><key>Minute</key><integer>0</integer></dict>
</dict>
</plist>
```

Then `launchctl load ~/Library/LaunchAgents/io.karaoke-night.youtube-check.plist`. The last run's output is in `tests/reports-last-run.log`.

## Adding a check

Use the `karaoke` fixture from `support/fixtures.mjs` (and, for checks of Karaoke Controls and the Player, `Night` from `support/night.mjs`). It gives each test a new browser with the extension and a new profile (a new visitor to YouTube):

```js
import { test, expect } from '../support/fixtures.mjs'
import { openYouTube } from '../support/youtube.mjs'

test('something the extension does', async ({ karaoke }) => {
  await openYouTube(karaoke.page, '/results?search_query=abba')
  await karaoke.recordYouTubeVersion()
  const world = await karaoke.world()
  const videos = await world.run(async (mod, query) => {
    const { Search } = await mod('search.mjs')   // the extension's own module
    return Search.videos(query)
  }, 'abba')
  expect(videos.length).toBeGreaterThan(5)
})
```

Some things to keep in mind:

- Pick videos and playlists that won't disappear, or find them by searching. The fixed ones in use are Rick Astley's *Never Gonna Give You Up*, *Me at the zoo* (the first video on YouTube), and two IDs one letter off Rick Astley's, which don't exist (`VIDEOS` in `support/night.mjs`).
- Assert what people would notice ("nearly every result has a title"), not YouTube's exact markup, so YouTube's harmless changes don't fail the check.
- Call `openYouTube` (or `checkNotBlocked`) after loading a page, so being blocked is reported as "couldn't be checked" rather than a failure.
- When a check can fail because of YouTube's data, attach that data (`attachEvidence`). Whoever fixes it will need it, and by then YouTube may be serving something else.

Every test's profile goes in your temp folder (or `YTKN_PROFILE_DIR`) and is deleted when it finishes; its browser is closed even when it fails. `YTKN_EXTENSION_PATH` tests another copy of the extension.
