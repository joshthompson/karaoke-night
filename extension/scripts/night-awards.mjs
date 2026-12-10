import { Config } from './config.mjs'
import { History } from './history.mjs'
import { Jingle } from './jingle.mjs'
import { Singers } from './singers.mjs'
import { Stats } from './stats.mjs'
import { Storage } from './storage.mjs'
import { Icon } from './svg.mjs'
import { Utils } from './utils.mjs'
import { Voice } from './voice.mjs'
import { formatDuration, formatList, localize, t, tn } from './i18n.mjs'

/**
 * The end of the night, on the Player: a little awards show for tonight's
 * singers, one award at a time, each with the winner's pixel animal, then a
 * thank-you, and then the Player's window closes as it always has (see
 * endNight in player.mjs). The voice reads each award out when Karaoke Host
 * Mode has it on, and the fanfare opens the show when the intro's on at all.
 *
 * Tonight is the session the Kiosk's Stats call "This session" (see
 * Stats.current). Only awards someone won are given, so a short night has a
 * short show, and a night of one song just a thank-you.
 */

/** How long each card shows, at the least (ms) */
const CARD_TIME = 4500
/** The thank-you, at the end, a little longer (ms) */
const LAST_CARD_TIME = 6000
/** A pause after the voice, before the next card (ms) */
const AFTER_VOICE = 900
/** The longest a card waits for the voice to finish (ms) */
const VOICE_LIMIT = 9000
/** The most animals on one card */
const MOST_ANIMALS = 6
/** How long the buttons stay after the mouse last moved (ms) */
const AWAKE_FOR = 2500

/**
 * One card of the show
 * @typedef {Object} YTKNAwardCard
 * @property {string} title The award, e.g. "Star of the night"
 * @property {string[]} names Whose animals to show (as sung, e.g. "Sam")
 * @property {string} winner Who won, to read, or ''
 * @property {string} detail e.g. "4 songs"
 * @property {string=} note Under that, smaller: where tonight's songs were saved
 * @property {string} voice What the voice says
 * @property {boolean=} brand Headed "Karaoke Night" (the first and last cards), not "Tonight's awards"
 */

/** The show on screen, if there is one */
let show = /** @type {{ element: HTMLElement, cancel: () => void } | null} */ (null)
/** Counts shows started and stopped, so one that's been stopped while it loaded doesn't go on */
let generation = 0

export const NightAwards = {
  /**
   * @param {YTKNHistory} history
   * @param {YTKNState} state
   * @param {number=} now
   * @returns {YTKNHistoryItem[]} Tonight's songs, oldest first
   */
  tonight(history, state, now = Date.now()) {
    return Stats.current(Stats.goes(history), now, state.sessionStart ?? 0)
  },

  /**
   * The cards for a night, in order: how the night went, the awards anyone
   * won, and a thank-you. With no awards (one song's no contest), just the
   * thank-you, with how the night went on it.
   * @param {YTKNHistoryItem[]} goes Tonight's songs, oldest first
   * @param {string=} playlist The title of tonight's YouTube playlist, if one was made
   * @returns {YTKNAwardCard[]}
   */
  cards(goes, playlist = '') {
    const stats = Stats.summarise(goes)
    const everyone = everyoneNamed(goes)
    const totals = [tn('songCount', stats.songs), stats.seconds ? t('statsOnStageFor', formatDuration(stats.seconds)) : '']
      .filter(Boolean).join(' · ')
    const won = goes.length > 1 ? awards(goes, stats, everyone.length) : []
    /** @type {YTKNAwardCard} */
    const thanks = {
      title: t('nightAwardsThanks'),
      names: everyone,
      winner: '',
      detail: won.length ? '' : totals,
      note: playlist ? t('nightAwardsPlaylist', playlist) : '',
      voice: t('voiceAwardsEnd'),
      brand: true,
    }
    if (!won.length) return [thanks]
    return [{
      title: t('nightAwardsNight'),
      names: everyone,
      winner: '',
      detail: totals,
      voice: t('voiceAwardsStart'),
      brand: true,
    }, ...won, thanks]
  },

  /**
   * Shows tonight's awards over everything, then calls onDone. Nothing's
   * shown (and false returned) if nobody sang tonight.
   * @param {YTKNState} state
   * @param {() => void} onDone When the show's over, or it's been closed
   * @returns {Promise<boolean>} Whether it's showing (or was stopped while it got ready)
   */
  async show(state, onDone) {
    NightAwards.stop()
    const started = ++generation
    const goes = NightAwards.tonight(await History.load(), state)
    if (started !== generation) return true
    if (!goes.length) return false
    const playlist = await playlistTitle(state, goes)
    if (started !== generation) return true

    const cards = NightAwards.cards(goes, playlist)
    const roster = [Singers.EVERYONE, ...(state.singers ?? []).filter(singer => !Singers.isEveryone(singer))]
    const speaking = !!state.titleCards && !!state.voice
    const element = localize(Utils.stringToDOM(`
      <div class="ytkn-awards" role="region" aria-label="${t('nightAwardsHeading')}">
        <div class="ytkn-awards-stage" aria-live="polite"></div>
        <div class="ytkn-awards-toolbar">
          <button class="ytkn-stage-btn" ytkn-action="next" title="${t('nightAwardsNext')}" aria-label="${t('nightAwardsNext')}">${Icon('next')}</button>
          <button class="ytkn-stage-btn" ytkn-action="close" title="${t('closePlayer')}" aria-label="${t('closePlayer')}">${Icon('close')}</button>
        </div>
      </div>
    `))
    document.body.append(element)

    let index = -1
    let step = 0
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      step++
      Voice.stop()
      Jingle.stop()
      element.remove()
      if (show?.element === element) show = null
      onDone()
    }
    const next = () => {
      if (finished) return
      const mine = ++step
      index++
      if (index >= cards.length) return finish()
      const card = cards[index]
      element.querySelector('.ytkn-awards-stage').innerHTML = cardHtml(card, state, roster)
      const last = index === cards.length - 1
      const shown = wait(last ? LAST_CARD_TIME : CARD_TIME)
      const said = speaking && card.voice
        ? Promise.race([Voice.say(card.voice, state), wait(VOICE_LIMIT)]).then(() => wait(AFTER_VOICE))
        : Promise.resolve()
      Promise.all([shown, said]).then(() => {
        if (mine === step) next()
      })
    }

    element.querySelector('[ytkn-action=next]').addEventListener('click', () => {
      Voice.stop()
      next()
    })
    element.querySelector('[ytkn-action=close]').addEventListener('click', finish)

    // The buttons, and the mouse, only while the mouse moves
    let idleTimer = 0
    element.addEventListener('mousemove', () => {
      element.classList.add('ytkn-awake')
      clearTimeout(idleTimer)
      idleTimer = setTimeout(() => element.classList.remove('ytkn-awake'), AWAKE_FOR)
    })

    // Stopped: no more cards, nothing more said, and no onDone
    const cancel = () => {
      finished = true
      step++
    }
    show = { element, cancel }
    if (state.titleCards) Jingle.play(state.volume ?? 1)
    next()
    return true
  },

  /**
   * Takes the show away without finishing it (no onDone): a new session's
   * started during it, or the extension's gone
   */
  stop() {
    generation++
    if (!show) return
    Voice.stop()
    Jingle.stop()
    show.cancel()
    show.element.remove()
    show = null
  },

  /** Is the show on screen */
  isShowing() {
    return !!show
  },
}

/**
 * The awards someone won tonight, in the order they're given
 * @param {YTKNHistoryItem[]} goes Oldest first
 * @param {YTKNStats} stats
 * @param {number} singerCount Singers named tonight
 * @returns {YTKNAwardCard[]}
 */
function awards(goes, stats, singerCount) {
  /** @type {YTKNAwardCard[]} */
  const cards = []
  const title = entry => entry.item.video.title

  // Opening act: whoever sang first
  const first = goes[0]
  cards.push({
    title: t('awardOpeningAct'),
    names: namesOf(first),
    winner: Singers.label(first.item.name || Singers.EVERYONE),
    detail: title(first),
    voice: t('voiceAwardOpeningAct', spoken(namesOf(first))),
  })

  // Star of the night: the most songs, if it's not a draw between everyone
  const named = stats.singers.filter(singer => !Singers.isEveryone(singer.name))
  const most = named[0]?.songs ?? 0
  const stars = named.filter(singer => singer.songs === most).map(singer => singer.name)
  if (most > 1 && (stars.length < singerCount || singerCount === 1)) {
    cards.push({
      title: t('awardMostSongs'),
      names: stars,
      winner: formatList(stars),
      detail: tn('songCount', most),
      voice: t('voiceAwardMostSongs', spoken(stars)),
    })
  }

  // Marathon: the longest song
  if (stats.longest) {
    cards.push({
      title: t('awardMarathon'),
      names: namesOf(stats.longest),
      winner: Singers.label(stats.longest.item.name || Singers.EVERYONE),
      detail: `${Utils.clockString(Stats.seconds(stats.longest))} · ${title(stats.longest)}`,
      voice: t('voiceAwardMarathon', spoken(namesOf(stats.longest))),
    })
  }

  // The biggest key change, up or down (up, if they're as big)
  const up = stats.highest?.item.pitch ?? 0
  const down = -(stats.lowest?.item.pitch ?? 0)
  if (up || down) {
    const entry = up >= down ? stats.highest : stats.lowest
    cards.push({
      title: up >= down ? t('awardReachingHigh') : t('awardGoingDeep'),
      names: namesOf(entry),
      winner: Singers.label(entry.item.name || Singers.EVERYONE),
      detail: `${up >= down ? tn('awardKeyUp', up) : tn('awardKeyDown', down)} · ${title(entry)}`,
      voice: t(up >= down ? 'voiceAwardReachingHigh' : 'voiceAwardGoingDeep', spoken(namesOf(entry))),
    })
  }

  // Best duo: the same two (or more) singing together most often
  /** @type {Map<string, { names: string[], count: number }>} */
  const duos = new Map()
  for (const entry of goes) {
    const names = Singers.split(entry.item.name).filter(name => !Singers.isEveryone(name))
    if (names.length < 2) continue
    const key = names.map(name => name.toLowerCase()).sort().join('\n')
    const duo = duos.get(key) ?? { names, count: 0 }
    duo.count++
    duos.set(key, duo)
  }
  const together = Math.max(0, ...[...duos.values()].map(duo => duo.count))
  const best = [...duos.values()].filter(duo => duo.count === together)
  if (together) {
    cards.push({
      title: t('awardBestDuo'),
      names: [...new Set(best.flatMap(duo => duo.names))],
      winner: formatList(best.map(duo => Singers.label(duo.names.join(Config.SINGER_LIST_SPLIT)))),
      detail: tn('duetCount', together),
      voice: t('voiceAwardBestDuo', formatList(best.map(duo => spoken(duo.names)))),
    })
  }
  return cards
}

/**
 * @param {YTKNAwardCard} card
 * @param {YTKNState} state
 * @param {string[]} roster For Everyone's picture
 * @returns {string} HTML
 */
function cardHtml(card, state, roster) {
  const animals = card.names.slice(0, MOST_ANIMALS)
    .map(name => `<img src="${Singers.avatarURL(name, state.avatars ?? {}, roster)}" alt="" />`)
    .join('')
  return `
    <div class="ytkn-title-card ytkn-awards-card">
      <div class="ytkn-title-card-inner">
        <div class="ytkn-title-card-presenting">― ${card.brand ? 'Karaoke Night' : t('nightAwardsHeading')} ―</div>
        <div class="ytkn-title-card-title">${Utils.safeText(card.title)}</div>
        ${animals ? `<div class="ytkn-awards-animals">${animals}</div>` : ''}
        ${card.winner ? `<div class="ytkn-title-card-name">${Utils.safeText(card.winner)}</div>` : ''}
        ${card.detail ? `<div class="ytkn-awards-detail">${Utils.safeText(card.detail)}</div>` : ''}
        ${card.note ? `<div class="ytkn-awards-detail ytkn-awards-note">${Utils.safeText(card.note)}</div>` : ''}
      </div>
    </div>
  `
}

/**
 * @param {YTKNHistoryItem} entry
 * @returns {string[]} Who sang it (Everyone, if nobody was named)
 */
function namesOf(entry) {
  const names = Singers.split(entry.item.name)
  return names.length ? names : [Singers.EVERYONE]
}

/**
 * Everyone who sang a song tonight, in the order they first sang, or just
 * Everyone if nobody was named
 * @param {YTKNHistoryItem[]} goes
 * @returns {string[]}
 */
function everyoneNamed(goes) {
  const seen = new Map()
  for (const entry of goes) {
    for (const name of Singers.split(entry.item.name)) {
      if (!Singers.isEveryone(name) && !seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), name)
    }
  }
  return seen.size ? [...seen.values()] : [Singers.EVERYONE]
}

/**
 * @param {string[]} names
 * @returns {string} e.g. "Sam and Priya", for the voice
 */
function spoken(names) {
  return formatList(names.map(name => Singers.isEveryone(name) ? t('everyone') : name))
}

/**
 * Tonight's YouTube playlist (see night-playlist.mjs), if it was made and
 * has tonight's songs in it
 * @param {YTKNState} state
 * @param {YTKNHistoryItem[]} goes
 * @returns {Promise<string>} Its title, or ''
 */
async function playlistTitle(state, goes) {
  if (!state.autoPlaylist) return ''
  const saved = (await Storage.get(Config.PLAYLIST_STORAGE_KEY))?.[Config.PLAYLIST_STORAGE_KEY]
  const ids = new Set(goes.map(entry => entry.item.video.id))
  return saved?.title && saved.videoIds?.some(id => ids.has(id)) ? saved.title : ''
}

/** @param {number} ms */
function wait(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}
