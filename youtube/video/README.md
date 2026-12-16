# The promo video

A 72-second video showing off Karaoke Night, made by a script: the extension's real screens, pixel animals, karaoke lyrics, and its own soundtrack.

For each language it makes, in `youtube/`:

- `karaoke-night-<language>.mp4`: the video
- `karaoke-night-<language>.png`: its thumbnail, 1280x720 (a `.jpg` instead if the PNG is over YouTube's 2 MB)
- `karaoke-night-<language>.txt`: its title and description for YouTube, with chapters

They're made from what's in this folder, so they're kept out of git.

```sh
node youtube/video/make-video.mjs                     # English
node youtube/video/make-video.mjs en de               # each of these languages
node youtube/video/make-video.mjs --no-video de       # just the thumbnail, title and description
node youtube/video/make-video.mjs --stills 3,22,40    # just pictures of these seconds, in youtube/video/stills/
node youtube/video/make-video.mjs --from 36 --to 52   # just this part: youtube/karaoke-night-en-preview.mp4
node youtube/video/make-video.mjs --fps 60            # smoother (30 if not given)
```

It needs Google Chrome (or set `CHROME`) and ffmpeg (`brew install ffmpeg`). A whole video takes about 3 minutes. Use `--stills` or `--from`/`--to` to check a change quickly.

Chrome only loads from the script's own server, so nothing is ever asked of YouTube.

## What's where

| To change | Edit |
| --- | --- |
| Any words on screen | `words/<language>.json`. `*Stars*` make words stand out |
| The title, description and chapter names on YouTube | `youtube` in `words/<language>.json` |
| Where the chapters start | `CHAPTERS` in `timeline.mjs` (YouTube needs 10 seconds or more for each) |
| The thumbnail | `drawThumbnail` in `video.mjs`, and `.thumbnail` in `video.css` |
| When things happen: tempo, scenes, the song's tune, clicks | `timeline.mjs` |
| The song's title and lyrics, and the singers' names | `song` and `singers` in `words/<language>.json` |
| How things look and move | `video.mjs` (a function for each scene) and `video.css` |
| The soundtrack | `music.mjs` |
| Which screens are taken, and what's typed and clicked | `screens.mjs` |

The pictures and the music share `timeline.mjs`, so they stay in time. Move a scene or a click there and both follow.

## The scenes

| Seconds | Scene | |
| --- | --- | --- |
| 0–8 | Intro | A disco ball drops, the band hops on, the sign lights up, and the tagline lights up karaoke style |
| 8–20 | Two screens | Karaoke Controls on a laptop, the Player on a TV, with the tune's hook playing on it |
| 20–32 | Search | Typing a search, adding a song, picking Remi and Link, and the song joining the queue |
| 32–36 | Title card | The real title card, with the extension's own fanfare, then a 3 2 1 countdown |
| 36–52 | Karaoke | The chorus, the lyrics lighting up with the tune, and the first two singers singing |
| 52–64 | Features | The key going up, with the music going up with it; the stats; a card theme on every beat |
| 64–72 | Outro | The last line again, the sign, "Free for Chrome", confetti |

## Other languages

Copy `words/en.json` to `words/<language>.json`, where `<language>` is a folder of `extension/_locales/` (e.g. `de`, `pt_BR`) or `extension/locales/` (`cy`), and translate it. Anything left out stays in English. Set `youtube.store` to the store link with `?hl=<language>`, if the Chrome Web Store has that language.

The extension's screens come out in that language by themselves. Then run `node youtube/video/make-video.mjs <language>`.

The song is sung in each language, to the same tune: `song.lyrics` has its four lines, with the words for each note (7, 7, 7 and 6 notes; the script stops if a line has a different number). A note can take more than one syllable or word when the language needs it, as "Heut ist " does in German. End a word with a space, so the lines read right and the Player's preview in Karaoke Controls lights up whole words.

The singers are Jamie, Remi and Link. A language that isn't written in Latin letters has its own names in `singers` (Japanese: アオイ, ヒカル, リン; Russian: Саша, Женя, Валя). Their animals stay the same.

## The soundtrack

The soundtrack is an original synthwave disco tune, made with Web Audio in the extension's own style (see `awards-music.mjs` and `jingle.mjs`), so it's nobody else's music. It's rendered offline in Chrome, then evened out to −14 LUFS for YouTube.

It's in A minor at 120 beats a minute. The chords are in `chordAt` and the chorus tune is `SONG`, both in `timeline.mjs`. The arrangement, scene by scene, is in `score()` in `music.mjs`.
