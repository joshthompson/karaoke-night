import { Singers } from '../singers.mjs'
import { SESSION_GAP, Stats } from '../stats.mjs'
import { Icon } from '../svg.mjs'
import { Utils } from '../utils.mjs'
import { formatDuration, formatList, formatNumber, locale, t, tn } from '../i18n.mjs'

/**
 * The Kiosk's Stats tab: numbers and charts about the songs sung, for this
 * session or all time. Bars are one colour (the accent), labelled with their
 * values, with a tooltip on each (see bindTips).
 */

/** Singers shown in the bar chart; the rest are folded into one row */
const TOP_SINGERS = 8
/** Nights shown in "Biggest nights" */
const NIGHTS_SHOWN = 12

export const KioskStats = {
  /**
   * @param {Object} data
   * @param {YTKNHistory} data.history
   * @param {Record<string, number>} data.avatars
   * @param {string[]} data.roster For Everyone's picture
   * @param {'session' | 'all' | null} data.scope null picks this session if it has songs
   * @param {number} data.sessionStart When this session started, or 0 (see Stats.current)
   * @returns {{ html: string, scope: 'session' | 'all' }}
   */
  render({ history, avatars, roster, scope, sessionStart }) {
    const now = Date.now()
    const goes = Stats.goes(history)
    const session = Stats.current(goes, now, sessionStart)
    scope ??= session.length ? 'session' : 'all'

    const picker = `
      <div class="ytkn-stats-scope" role="tablist">
        <button role="tab" ytkn-list-action="stats-scope" ytkn-scope="session" aria-selected="${scope === 'session'}">${t('statsThisSession')}</button>
        <button role="tab" ytkn-list-action="stats-scope" ytkn-scope="all" aria-selected="${scope === 'all'}">${t('statsAllTime')}</button>
      </div>
    `
    const avatar = name => `<img class="ytkn-stats-avatar" src="${Singers.avatarURL(name, avatars, roster)}" alt="" />`

    if (scope === 'session') {
      if (!session.length) {
        return { scope, html: picker + empty(t('statsSessionEmptyTitle'), t('statsSessionEmptyText')) }
      }
      const stats = Stats.summarise(session)
      const ongoing = now - stats.last <= SESSION_GAP
      const length = (ongoing ? now : stats.last + Stats.seconds(session.at(-1)) * 1000) - stats.first
      const hours = length / 3600000
      return {
        scope,
        html: `
          ${picker}
          <p class="ytkn-stats-intro">${t('statsSessionIntro', timeString(stats.first), formatDuration(length / 1000))}</p>
          ${tiles([
            [t('statsSongs'), formatNumber(stats.songs)],
            [t('statsOnStage'), formatDuration(stats.seconds, 'narrow')],
            [t('statsSingers'), formatNumber(singerCount(stats))],
            hours >= 0.5
              ? [t('statsSongsAnHour'), formatNumber(stats.songs / hours, { minimumFractionDigits: 1, maximumFractionDigits: 1 })]
              : [t('statsDuets'), formatNumber(stats.duets)],
          ])}
          ${section(t('statsWhoSangMost'), singerBars(stats, avatar))}
          ${section(t('statsThroughTheNight'), timelineChart(session, ongoing ? now : stats.last))}
          ${stats.topSongs[0]?.count > 1 ? section(t('statsSungMoreThanOnce'), songList(stats.topSongs.filter(song => song.count > 1))) : ''}
          ${awards(stats)}
        `,
      }
    }

    if (!goes.length) {
      return { scope, html: picker + empty(t('statsAllEmptyTitle'), t('statsAllEmptyText')) }
    }
    const stats = Stats.summarise(goes)
    const sessions = Stats.sessions(goes)
    return {
      scope,
      html: `
        ${picker}
        <p class="ytkn-stats-intro">${t('statsSince', dateString(stats.first))}</p>
        ${tiles([
          [t('statsSongs'), formatNumber(stats.songs)],
          [t('statsOnStage'), formatDuration(stats.seconds, 'narrow')],
          [t('statsNights'), formatNumber(sessions.length)],
          [t('statsSingers'), formatNumber(singerCount(stats))],
        ])}
        ${section(t('statsWhoSangMost'), singerBars(stats, avatar))}
        ${section(t('statsMostSung'), songList(stats.topSongs.slice(0, 5)))}
        ${section(t('statsMicComesAlive'), hourChart(stats.byHour))}
        ${sessions.length > 1 ? section(t('statsBiggestNights'), nightsChart(sessions)) : ''}
        ${awards(stats, sessions)}
      `,
    }
  },

  /**
   * Tooltips for anything in the list with a ytkn-tip attribute. Call once.
   * @param {HTMLElement} list The scrolling list
   */
  bindTips(list) {
    const tip = document.createElement('div')
    tip.className = 'ytkn-stats-tip'
    tip.setAttribute('role', 'tooltip')
    const show = event => {
      const target = event.target.closest?.('[ytkn-tip]')
      if (!target || !list.contains(target)) return hide()
      if (!tip.isConnected) list.append(tip)
      tip.textContent = target.getAttribute('ytkn-tip')
      const box = target.getBoundingClientRect()
      const area = list.getBoundingClientRect()
      tip.classList.add('ytkn-stats-tip-on')
      const left = box.left + box.width / 2 - area.left
      const half = tip.offsetWidth / 2
      tip.style.left = `${Math.min(Math.max(left, half + 4), list.clientWidth - half - 4)}px`
      tip.style.top = `${box.top - area.top + list.scrollTop - tip.offsetHeight - 6}px`
    }
    const hide = () => tip.classList.remove('ytkn-stats-tip-on')
    list.addEventListener('pointerover', show)
    list.addEventListener('focusin', show)
    list.addEventListener('pointerleave', hide)
    list.addEventListener('focusout', hide)
    list.addEventListener('scroll', hide)
  },
}

/**
 * @param {string} title
 * @param {string} text
 */
function empty(title, text) {
  return `<div class="ytkn-kiosk-empty"><strong>${title}</strong>${text}</div>`
}

/**
 * @param {string} title
 * @param {string} body
 */
function section(title, body) {
  return body ? `<section class="ytkn-stats-section"><h3 class="ytkn-kiosk-heading">${title}</h3>${body}</section>` : ''
}

/**
 * Big numbers along the top
 * @param {[string, string | number][]} items
 */
function tiles(items) {
  return `<div class="ytkn-stats-tiles">${items.map(([label, value]) => `
    <div class="ytkn-stats-tile">
      <span class="ytkn-stats-tile-value">${value}</span>
      <span class="ytkn-stats-tile-label">${label}</span>
    </div>
  `).join('')}</div>`
}

/**
 * @param {YTKNStats} stats
 * @returns {number} People who sang (not counting Everyone)
 */
function singerCount(stats) {
  return stats.singers.filter(singer => !Singers.isEveryone(singer.name)).length
}

/**
 * Horizontal bars, longest first
 * @param {YTKNStats} stats
 * @param {(name: string) => string} avatar
 */
function singerBars(stats, avatar) {
  if (!stats.singers.length) return ''
  const shown = stats.singers.slice(0, TOP_SINGERS)
  const rest = stats.singers.slice(TOP_SINGERS)
  const max = shown[0].songs
  const row = (picture, name, songs, seconds, tipName) => `
    <div class="ytkn-stats-bar-row" tabindex="0" ytkn-tip="${Utils.safeText(tipName)}: ${tn('songCount', songs)}${seconds ? ` · ${t('statsOnStageFor', formatDuration(seconds))}` : ''}">
      ${picture}
      <span class="ytkn-stats-bar-name">${Utils.safeText(name)}</span>
      <span class="ytkn-stats-bar-track"><span class="ytkn-stats-bar" style="width: ${Math.max(songs / max * 100, 2)}%"></span></span>
      <span class="ytkn-stats-bar-value">${formatNumber(songs)}</span>
    </div>
  `
  return `<div class="ytkn-stats-bars">
    ${shown.map(singer => row(avatar(singer.name), Singers.label(singer.name), singer.songs, singer.seconds, Singers.label(singer.name))).join('')}
    ${rest.length ? row(
      `<span class="ytkn-stats-avatar ytkn-stats-avatar-more">+${formatNumber(rest.length)}</span>`,
      tn('moreCount', rest.length),
      rest.reduce((sum, singer) => sum + singer.songs, 0),
      rest.reduce((sum, singer) => sum + singer.seconds, 0),
      formatList(rest.map(singer => Singers.label(singer.name))),
    ) : ''}
  </div>`
}

/**
 * Vertical bars along a baseline, the tallest labelled with its value
 * @param {{ count: number, tip: string, label?: string }[]} columns
 * @param {string} description For screen readers
 */
function columnChart(columns, description) {
  const max = Math.max(...columns.map(column => column.count), 1)
  const peak = columns.findIndex(column => column.count === max)
  return `
    <div class="ytkn-stats-chart" role="img" aria-label="${Utils.safeText(description)}">
      <div class="ytkn-stats-columns" style="grid-template-columns: repeat(${columns.length}, minmax(0, 1fr))">
        ${columns.map((column, i) => `
          <span class="ytkn-stats-col" ytkn-tip="${Utils.safeText(column.tip)}">
            ${column.count ? `<span class="ytkn-stats-col-bar" style="height: ${column.count / max * 100}%">
              ${i === peak ? `<span class="ytkn-stats-col-value">${formatNumber(column.count)}</span>` : ''}
            </span>` : ''}
          </span>
        `).join('')}
      </div>
      <div class="ytkn-stats-axis" style="grid-template-columns: repeat(${columns.length}, minmax(0, 1fr))">
        ${columns.map(column => `<span>${column.label ?? ''}</span>`).join('')}
      </div>
    </div>
  `
}

/**
 * Labels for about four of the columns, evenly spread, always the first
 * @param {number} count
 * @returns {(i: number) => boolean}
 */
function labelEvery(count) {
  const step = Math.max(1, Math.ceil(count / 4))
  return i => i % step === 0
}

/**
 * Songs started in each slice of the session
 * @param {YTKNHistoryItem[]} session
 * @param {number} end
 */
function timelineChart(session, end) {
  const { start, size, counts } = Stats.timeline(session, end)
  if (counts.length < 2) return ''
  const labelled = labelEvery(counts.length)
  return columnChart(counts.map((count, i) => ({
    count,
    tip: `${timeString(start + i * size)} – ${timeString(start + (i + 1) * size)}: ${tn('songCount', count)}`,
    label: labelled(i) ? timeString(start + i * size) : '',
  })), tn('statsTimelineDescription', size / 60000))
}

/**
 * Songs started in each hour of the day, from noon round to noon, without
 * the quiet hours at either end
 * @param {number[]} byHour
 */
function hourChart(byHour) {
  const hours = Array.from({ length: 24 }, (_, i) => (i + 12) % 24)
  const first = hours.findIndex(hour => byHour[hour])
  const last = hours.findLastIndex(hour => byHour[hour])
  if (first < 0) return ''
  // At least a few hours, so one busy hour isn't one fat bar
  const from = Math.max(0, Math.min(first, last - 5))
  const shown = hours.slice(from, Math.max(last, from + 5) + 1)
  const labelled = labelEvery(shown.length)
  return columnChart(shown.map((hour, i) => ({
    count: byHour[hour],
    tip: `${hourString(hour)} – ${hourString((hour + 1) % 24)}: ${tn('songCount', byHour[hour])}`,
    label: labelled(i) ? hourString(hour) : '',
  })), t('statsHoursDescription'))
}

/**
 * Songs sung each night, most recent nights
 * @param {YTKNHistoryItem[][]} sessions
 */
function nightsChart(sessions) {
  const shown = sessions.slice(-NIGHTS_SHOWN)
  const labelled = labelEvery(shown.length)
  return columnChart(shown.map((session, i) => {
    const seconds = session.reduce((sum, entry) => sum + Stats.seconds(entry), 0)
    return {
      count: session.length,
      tip: `${dateString(session[0].when, true)}: ${tn('songCount', session.length)}${seconds ? ` · ${formatDuration(seconds)}` : ''}`,
      label: labelled(i) || i === shown.length - 1 ? dateString(session[0].when) : '',
    }
  }), tn('statsNightsDescription', shown.length))
}

/**
 * @param {YTKNSongStat[]} songs
 */
function songList(songs) {
  if (!songs.length) return ''
  return songs.map((song, i) => `
    <div class="ytkn-kiosk-row ytkn-stats-song">
      <span class="ytkn-stats-rank">${formatNumber(i + 1)}</span>
      <span class="ytkn-kiosk-thumb"><img src="${Utils.videoImage(song.video.id, 'mqdefault')}" alt="" loading="lazy" /></span>
      <span class="ytkn-kiosk-row-text">
        <span class="ytkn-kiosk-row-title">${Utils.safeText(song.video.title)}</span>
        <span class="ytkn-kiosk-row-sub">${Utils.safeText(formatList(song.singers.slice(0, 3).map(name => Singers.label(name))))}${song.singers.length > 3 ? ` +${formatNumber(song.singers.length - 3)}` : ''}</span>
      </span>
      <span class="ytkn-stats-times">${formatNumber(song.count)}×</span>
    </div>
  `).join('')
}

/**
 * Fun facts, each only if there's something to say
 * @param {YTKNStats} stats
 * @param {YTKNHistoryItem[][]=} sessions All time only
 */
function awards(stats, sessions) {
  const cards = []
  const card = (icon, label, value, detail = '') => cards.push(`
    <div class="ytkn-stats-award">
      <span class="ytkn-stats-award-label">${Icon(icon)} ${label}</span>
      <span class="ytkn-stats-award-value">${value}</span>
      ${detail ? `<span class="ytkn-stats-award-detail">${detail}</span>` : ''}
    </div>
  `)
  const who = entry => Utils.safeText(Singers.label(entry.item.name || Singers.EVERYONE))
  const title = entry => Utils.safeText(entry.item.video.title)

  if (sessions?.length > 1) {
    const biggest = sessions.reduce((best, session) => session.length > best.length ? session : best)
    card('history', t('awardBiggestNight'), tn('songCount', biggest.length), dateString(biggest[0].when, true))
  }
  if (stats.longest) {
    card('restart', t('awardMarathon'), Utils.clockString(Stats.seconds(stats.longest)), `${title(stats.longest)} · ${who(stats.longest)}`)
  }
  if (stats.highest) {
    card('up', t('awardReachingHigh'), tn('awardKeyUp', stats.highest.item.pitch), `${who(stats.highest)} · ${title(stats.highest)}`)
  }
  if (stats.lowest) {
    card('down', t('awardGoingDeep'), tn('awardKeyDown', -stats.lowest.item.pitch), `${who(stats.lowest)} · ${title(stats.lowest)}`)
  }
  if (stats.fastest) {
    card('next', t('awardSpeedDemon'), Utils.speedString(stats.fastest.item.speed), `${who(stats.fastest)} · ${title(stats.fastest)}`)
  }
  if (stats.duets || stats.group) {
    const parts = [stats.duets ? tn('duetCount', stats.duets) : '', stats.group ? tn('forEveryoneCount', stats.group) : ''].filter(Boolean)
    card('group', t('awardTeamwork'), formatNumber((stats.duets + stats.group) / stats.songs, { style: 'percent' }), t('awardTeamworkDetail', formatList(parts)))
  }
  if (stats.keyChanges) {
    card('mic', t('awardKeyChanges'), tn('songCount', stats.keyChanges), t('awardKeyChangesDetail'))
  }
  return cards.length ? section(t('statsAwards'), `<div class="ytkn-stats-awards">${cards.join('')}</div>`) : ''
}

/**
 * @param {number} when
 * @returns {string} e.g. "8:15 pm", in the reader's language's way
 */
function timeString(when) {
  return new Date(when).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

/**
 * @param {number} hour 0 to 23
 * @returns {string} e.g. "9:00 pm" or "21:00", in the reader's language's way
 */
function hourString(hour) {
  return new Date(2000, 0, 1, hour).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
}

/**
 * @param {number} when
 * @param {boolean=} long With the weekday
 */
function dateString(when, long = false) {
  return new Date(when).toLocaleDateString(locale, long
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short' })
}
