import { Singers } from './singers.mjs'
import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'
import { CardThemes } from './card-themes.mjs'

/**
 * The title card shown before each song (when the intro's on): who's
 * singing what, like an old karaoke video. The Player shows it full screen,
 * and the Kiosk's preview shows it too while it's up. It's in the host's
 * card theme (see CardThemes), once that's ready (CardThemes.prepare), or
 * else the classic card. It fills, and is sized by, the nearest size
 * container (cqh): put it in a 16:9 .ytkn-card-box.
 * @param {YTKNQueueItem} item
 * @param {YTKNState=} state For its theme, and what the theme needs
 * @returns {string} HTML
 */
export function titleCardHtml(item, state) {
  return CardThemes.html(item, state) ?? karaokeNightHtml(item)
}

/**
 * The classic card: neon, a sunset and the animals watching. Its styles are
 * in youtube.css.
 * @param {YTKNQueueItem} item
 * @returns {string} HTML
 */
function karaokeNightHtml(item) {
  return `
    <div class="ytkn-title-card">
      <div class="ytkn-title-card-inner">
        <div class="ytkn-title-card-title">Karaoke Night</div>
        <div class="ytkn-title-card-presenting">― ${item.last ? t('lastSongOfNight') : t('titleCardPresenting')} ―</div>
        <div class="ytkn-title-card-song">${Utils.safeText(item.video.title)}</div>
        <div class="ytkn-title-card-name"><small>${t('titleCardPerformedBy')}</small> ${Utils.safeText(Singers.label(item.name))}</div>
      </div>
    </div>
  `
}
