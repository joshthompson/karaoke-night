import { Singers } from './singers.mjs'
import { Utils } from './utils.mjs'
import { t } from './i18n.mjs'

/**
 * The title card shown before each song (when the intro's on): who's
 * singing what, like an old karaoke video. The Player shows it full screen,
 * and the Kiosk's preview shows it too while it's up. Its styles are in
 * youtube.css, sized by the nearest size container (cqh).
 * @param {YTKNQueueItem} item
 * @returns {string} HTML
 */
export function titleCardHtml(item) {
  return `
    <div class="ytkn-title-card">
      <div class="ytkn-title-card-inner">
        <div class="ytkn-title-card-title">Karaoke Night</div>
        <div class="ytkn-title-card-presenting">― ${t('titleCardPresenting')} ―</div>
        <div class="ytkn-title-card-song">${Utils.safeText(item.video.title)}</div>
        <div class="ytkn-title-card-name"><small>${t('titleCardPerformedBy')}</small> ${Utils.safeText(Singers.label(item.name))}</div>
      </div>
    </div>
  `
}
