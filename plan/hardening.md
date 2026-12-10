# Hardening Karaoke Night against YouTube changing

Karaoke Night is built on YouTube's own pages: their data, their elements, their player. YouTube changes these whenever it likes, and tries changes out on some visitors before everyone else (A/B tests and gradual rollouts), so something can break for some people and not others, and come and go. We can't stop that. What we can do is:

1. **Find out first**, before people at a party do.
2. **Need less of YouTube**, and have more than one way to find what we do need.
3. **Fail gently**: when something breaks, the night carries on, and the host is told what's wrong.
4. **Fix it fast**, without waiting days for a Chrome Web Store review.

This is what's done, and what's still worth doing, most valuable first.

## Done

- **The YouTube check** (`tests/`, see [its README](../tests/README.md)). It runs the real extension against live YouTube twice a day on GitHub, opens an issue when something breaks, and says which version of YouTube, and which experiments, each run got. It covers search, playlists (built-in, seasonal and each language's), reading videos on pages, the ⋮ menus, the header button, and a whole night on the Player.
- **The Player skips songs YouTube can't play.** Before, the Player sat on a deleted video, a blocked one, or YouTube's "Something went wrong" all night. Now it shows what YouTube said on the big screen and in Karaoke Controls, then skips the song. It looks for the problem in three ways (`player-errors.mjs`, and `STUCK_AFTER` in `player.mjs`), the last of which needs none of YouTube's elements: a song that never starts. After two songs in a row fail, it stops skipping and waits for the host, because by then it's YouTube (signed out, offline, its robot check), not the songs, and skipping would empty the queue in a minute.
- **Search reads YouTube's page data by matching its braces**, not by what YouTube happens to put after it (`extractInitialData` in `search.mjs`).
- **No `:has()` in our layout.** Once, in an early run of the YouTube check, Karaoke Controls' Speed, Key and Delay cells lost their layout with YouTube's watch page loaded behind them for the preview: **Faster** couldn't be clicked, the ⓘ buttons jumped to the page's corner, and "Show who's up next" wrapped one word per line. Every rule that went missing used `:has(.a-class)`, and the preview had turned on a rule that ran `:has()` against every element of YouTube's page. It didn't happen again in 14 tries with the old styles and the preview playing (nor in 11 with the new ones), so the cause isn't proven, but nothing it pointed at is left. The settings cells have classes of their own (`ytkn-kiosk-setting-stepper`, `-range`, `-switch`), and the elements around YouTube's player are marked by the extension (`Utils.markAncestors`) instead of found with `:has()`, on the Player as well as for the preview. `kiosk-layout.spec.mjs` checks the settings' layout throughout a preview, so the YouTube check will show it if it comes back.

## Worth doing

### 1. Fix breakages without a store review

**The problem.** When YouTube renames something, the fix is often one selector. But a new version takes the Chrome Web Store anything from hours to several days to review, and parties are on Saturday nights.

**The idea.** Keep the YouTube selectors and a few settings as data in a small JSON file on the website (`site/youtube.json`, published by the Pages workflow). The background script fetches it once a day and keeps it in storage. The extension uses it in place of the selectors built into the code, and falls back to the built-in ones if it can't fetch the file, or if a value fails a sanity check.

- **Data only, never code.** Manifest V3 and the store's rules forbid running code from elsewhere. Selector strings, numbers and on/off switches are fine. Nothing from the file goes near `innerHTML` or `eval`.
- **Switches to turn features off** (the ⋮ menu items, the preview, the night's playlist) if one starts doing harm, until a fix is out.
- **The YouTube check runs against the file too**, so a change to it is tested before it's published.
- **Privacy.** The fetch tells GitHub Pages the user's IP address once a day. Say so in the privacy policy.

This needs #2 first, so there's one place for the file's values to go.

### 2. One module for everything of YouTube's

**The problem.** YouTube's selectors are spread over `player.mjs`, `kiosk-preview.mjs`, `utils.mjs`, `video-cards.mjs`, `video-menu.mjs`, `page-header.mjs`, `youtube.mjs` and the CSS. Several key ones have no fallback: the Player finds YouTube's player only as `ytd-watch-flexy ytd-player#ytd-player`, and which video is loaded only from `ytd-watch-flexy[video-id]`.

**The idea.** A `youtube-dom.mjs` with a function for each thing we need (`watchPlayer()`, `loadedVideoId()`, `isAdvertShowing()`, `videoTitle()`, `menuLists()`…). Each tries several ways in order, and remembers which one worked, so the YouTube check (and #4) can report "found by the fallback" before the first way stops working altogether. `player-errors.mjs` is the first piece of this.

### 3. Hide everything of YouTube's on the Player, not a list of things

**The problem.** `ytkn-player.css` hides YouTube's controls and overlays by name: about forty classes. Every overlay YouTube adds shows over the lyrics until it's added to the list. (`ytp-fullscreen-grid` is one that was added after it appeared.) The YouTube check now catches new ones, but only after they've shipped.

**The idea.** Hide every child of `#movie_player` except the video's container, unless an advert's on: `#movie_player:not(.ad-showing) > :not(.html5-video-container) { display: none !important }`, with the advert's own UI (its Skip button) left alone. Check YouTube's player still sizes and plays the video with everything else hidden; the YouTube check's overlay and layout steps cover this.

### 4. Tell the host when YouTube has changed something

**The problem.** When something breaks, it breaks silently: search finds nothing, a menu item doesn't appear, the preview stays blank. The host can't tell a YouTube change from their wifi.

**The idea.** The extension notices for itself, and Karaoke Controls shows a friendly line ("YouTube has changed something, so search may not work. There may be an update for Karaoke Night.") with a way to report it. Things to notice:

- search returns nothing although YouTube's page had its data in it
- the Player can't find YouTube's player on a watch page for 15 seconds
- a ⋮ menu opened that's none of the kinds the extension knows
- `STUCK_AFTER` skipping a song, which means YouTube's own error signs went unnoticed
- any fallback from #2 being used

### 5. A second way to tell an advert from a song

**The problem.** The Player knows an advert's on only from `#movie_player.ad-showing`. Without it, it takes the advert for the song: it shows the intro, then rewinds the advert, and YouTube's player fails. (The YouTube check proved this by breaking that class in a copy of the extension.)

**The idea.** Also compare the video's length with the song's length from the queue: an advert is rarely within a few seconds of the song. And look for the advert's UI (`.video-ads` with something in it). Trust the class when they agree; when they don't, wait before starting the song.

### 6. Know when a watch page is ready

**The problem.** `Utils.currentVideo()` reads the title from `ytd-watch-metadata h1` and throws if it isn't there. The Player relies on that throw: it means "not ready yet, try again next tick". Making it not throw (the obvious fix) made the Player queue videos as "Unknown video", which the YouTube check caught. If YouTube moves the heading, the Player can't start a night from a watch page, and the watch page's ⋮ item says it can't read the video.

**The idea.** Make readiness explicit: `currentVideo()` returns null until the page's title is known, and its callers wait for that, with the title from `Search.video(id)` (YouTube's page data, which doesn't depend on its elements) as the fallback. Not the page's title meta, which YouTube leaves on the first video when moving between videos, nor the player's own title, which is the advert's during one.

### 7. Try a song again before skipping it

YouTube's "Something went wrong. Refresh or try again later" is sometimes a passing problem. Before skipping a song for that error (not for "Video unavailable"), the Player could reload its page once and carry on from where the song got to (`PlayerLink.savePosition` already keeps the place). This should only happen once per song, and not during the intro.

### 8. Read less of YouTube's text

A few things depend on YouTube's English:

- live videos are recognised by "LIVE" (`LIVE_TEXT_REGEX`, `[aria-label="LIVE"]` in `video-cards.mjs`)
- mixes lose their "Mix - " prefix only in English

The German run of the YouTube check passes because another sign works there, but each needs a sign that isn't words: a class, a badge's style, or the card's data.

### 9. Check more of what people use

- **YouTube Music.** The extension adds its button, ⋮ items and card reading on music.youtube.com, but the check doesn't cover it.
- **Signed in, with Premium.** That's how most nights are run: no adverts, a home feed, and other experiments. It needs a test account's cookies as a secret, and YouTube may flag an account used by a robot, so run it from a Mac rather than GitHub.
- **Narrow windows.** YouTube's watch page changes layout below about 1000px, which moves the suggestions (and their cards) under the video.

### 10. Fast checks of YouTube's data on every commit

Every time the YouTube check meets a new layout (a new kind of card, a new shape of search results), keep YouTube's data from that run as a file in `tests/fixtures/`, and test `search.mjs`'s reading against all of them in plain Node, in milliseconds, on every commit. This catches us breaking the reading of an older layout that some people still get. It needs the reading functions (`parseResults`, `parsePlaylists`…) in a module that doesn't touch `chrome.*` when imported, so Node can load it.

### 11. An advert that stays paused

Once in about ten runs, an advert on the Player stopped 7 seconds in and stayed paused, so the song never started. If it's the extension holding the advert back (view-flag.js and `hold()` in `player.mjs`, which pause anything that starts playing before the Player has started the song) when YouTube marks it as an advert a moment late, it'll happen in real nights too. The YouTube check now fails with what it saw when this happens (`held` says whether the extension paused it). If the extension did, re-check `isAdShowing()` shortly after holding, and release the video if it turns out to be an advert.

Once (9 December 2026), the song itself stopped on the Player 9 seconds in, just after an advert on the preview, and stayed paused for minutes. The Player has no way out of that: it isn't an error, so nothing skips it, and nothing presses play. The YouTube check's preview test now reports what the Player saw (`paused`, `held`, `ad`) when it happens. If it's the extension holding the song, it's the same fix; if it's YouTube, the Player could press play once when a song it started is paused without anyone pausing it in Karaoke Controls.
