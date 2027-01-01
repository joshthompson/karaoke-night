import { Queue } from './queue.mjs'
import { Singers } from './singers.mjs'
import { Utils } from './utils.mjs'
import { t, tn } from './i18n.mjs'

/**
 * Who's up next: the pill along the top of the Player (when "Show who's up
 * next on screen" is on), and a small copy of it over the Kiosk's preview,
 * so the preview looks like what's on the big screen. Styled by .ytkn-up-next
 * in ytkn-player.css.
 */

/** Singers the Player names; the rest are "+ n more" */
const SHOWN = 4

/**
 * @param {YTKNQueue} queue
 * @param {YTKNState} state
 * @param {number=} remaining Seconds left of the song playing, if known
 * @param {number=} shown How many singers to name (fewer where it's small)
 * @returns {string} The pill's contents
 */
export function upNextHtml(queue, state, remaining, shown = SHOWN) {
  const waits = Queue.waitTimes(queue, remaining)
  const upNext = queue.items.slice(1, 1 + shown)
  const more = queue.items.length - 1 - upNext.length
  const roster = [Singers.EVERYONE, ...(state.singers ?? []).filter(name => !Singers.isEveryone(name))]
  const avatars = state.avatars ?? {}
  // Everyone's avatar is a crowd; a duet shows both singers' animals; nobody,
  // the YouTube picture of the guest who asked for the song, or a mystery animal
  const faces = item => {
    const requester = Singers.requester(item)
    if (requester) {
      return `<span class="ytkn-up-next-faces"><img class="ytkn-up-next-guest" src="${Utils.safeText(requester.picture)}" alt="" referrerpolicy="no-referrer" /></span>`
    }
    const name = item.name ?? ''
    const names = Singers.isEveryone(name) ? [name] : Singers.split(name).slice(0, 2)
    if (!names.length) names.push('')
    return `<span class="ytkn-up-next-faces">${names.map(singer =>
      `<img src="${Singers.avatarURL(singer, avatars, roster)}" alt="" />`).join('')}</span>`
  }
  return `<span class="ytkn-up-next-label">${t('upNext')}</span>` + (upNext.length === 0
    // (or, if the host's said so, nothing more to come)
    ? `<span class="ytkn-up-next-empty">${Queue.isLastSong(queue, queue.items[0]) ? t('lastSongOfNight') : t('nothingQueuedYet')}</span>`
    : upNext.map((item, i) => `
        <span class="ytkn-up-next-item">
          ${faces(item)}
          <span class="ytkn-up-next-name">${Utils.safeText(Singers.songLabel(item))}</span>
          <span class="ytkn-up-next-time">${i === 0 && waits[1] < 60 ? t('upNextNext') : Utils.minutesString(waits[i + 1])}</span>
        </span>
      `).join('') + (more > 0 ? `<span class="ytkn-up-next-more">${tn('moreCount', more)}</span>` : ''))
}

/** @type {WeakMap<Element, string>} What each pill was last drawn with */
const drawn = new WeakMap()

/**
 * Draws the pill, only when it's changed, so guests' pictures don't flicker.
 * (Compared with what it was drawn with: its innerHTML never reads back the
 * same.)
 * @param {HTMLElement} banner
 * @param {string} html From upNextHtml
 */
export function drawUpNext(banner, html) {
  if (drawn.get(banner) === html) return
  drawn.set(banner, html)
  Utils.redraw(banner, html)
}
