import { Singers } from '../singers.mjs'
import { SESSION_GAP, Stats } from '../stats.mjs'
import { Icon } from '../svg.mjs'
import { Utils } from '../utils.mjs'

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
   * @returns {{ html: string, scope: 'session' | 'all' }}
   */
  render({ history, avatars, roster, scope }) {
    const now = Date.now()
    const goes = Stats.goes(history)
    const session = Stats.current(goes, now)
    scope ??= session.length ? 'session' : 'all'

    const picker = `
      <div class="ytkn-stats-scope" role="tablist">
        <button role="tab" ytkn-list-action="stats-scope" ytkn-scope="session" aria-selected="${scope === 'session'}">This session</button>
        <button role="tab" ytkn-list-action="stats-scope" ytkn-scope="all" aria-selected="${scope === 'all'}">All time</button>
      </div>
    `
    const avatar = name => `<img class="ytkn-stats-avatar" src="${Singers.avatarURL(name, avatars, roster)}" alt="" />`

    if (scope === 'session') {
      if (!session.length) {
        return { scope, html: picker + empty('No songs yet this session', 'Stats show up here once the first song starts') }
      }
      const stats = Stats.summarise(session)
      const ongoing = now - stats.last <= SESSION_GAP
      const length = (ongoing ? now : stats.last + Stats.seconds(session.at(-1)) * 1000) - stats.first
      const hours = length / 3600000
      return {
        scope,
        html: `
          ${picker}
          <p class="ytkn-stats-intro">Started ${timeString(stats.first)} · ${durationString(length / 1000)} of karaoke so far</p>
          ${tiles([
            ['Songs', stats.songs],
            ['On stage', durationString(stats.seconds, true)],
            ['Singers', singerCount(stats)],
            hours >= 0.5 ? ['Songs an hour', (stats.songs / hours).toFixed(1)] : ['Duets', stats.duets],
          ])}
          ${section('Who sang most', singerBars(stats, avatar))}
          ${section('Songs through the night', timelineChart(session, ongoing ? now : stats.last))}
          ${stats.topSongs[0]?.count > 1 ? section('Sung more than once', songList(stats.topSongs.filter(song => song.count > 1))) : ''}
          ${awards(stats)}
        `,
      }
    }

    if (!goes.length) {
      return { scope, html: picker + empty('Nothing sung yet', 'Every song sung adds to the stats here') }
    }
    const stats = Stats.summarise(goes)
    const sessions = Stats.sessions(goes)
    return {
      scope,
      html: `
        ${picker}
        <p class="ytkn-stats-intro">Since ${dateString(stats.first)}</p>
        ${tiles([
          ['Songs', stats.songs],
          ['On stage', durationString(stats.seconds, true)],
          ['Nights', sessions.length],
          ['Singers', singerCount(stats)],
        ])}
        ${section('Who sang most', singerBars(stats, avatar))}
        ${section('Most sung songs', songList(stats.topSongs.slice(0, 5)))}
        ${section('When the mic comes alive', hourChart(stats.byHour))}
        ${sessions.length > 1 ? section('Biggest nights', nightsChart(sessions)) : ''}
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
    <div class="ytkn-stats-bar-row" tabindex="0" ytkn-tip="${Utils.safeText(tipName)}: ${plural(songs, 'song')}${seconds ? ` · ${durationString(seconds)} on stage` : ''}">
      ${picture}
      <span class="ytkn-stats-bar-name">${Utils.safeText(name)}</span>
      <span class="ytkn-stats-bar-track"><span class="ytkn-stats-bar" style="width: ${Math.max(songs / max * 100, 2)}%"></span></span>
      <span class="ytkn-stats-bar-value">${songs}</span>
    </div>
  `
  return `<div class="ytkn-stats-bars">
    ${shown.map(singer => row(avatar(singer.name), singer.name, singer.songs, singer.seconds, singer.name)).join('')}
    ${rest.length ? row(
      `<span class="ytkn-stats-avatar ytkn-stats-avatar-more">+${rest.length}</span>`,
      `${rest.length} more`,
      rest.reduce((sum, singer) => sum + singer.songs, 0),
      rest.reduce((sum, singer) => sum + singer.seconds, 0),
      rest.map(singer => singer.name).join(', '),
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
              ${i === peak ? `<span class="ytkn-stats-col-value">${column.count}</span>` : ''}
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
    tip: `${timeString(start + i * size)} – ${timeString(start + (i + 1) * size)}: ${plural(count, 'song')}`,
    label: labelled(i) ? timeString(start + i * size) : '',
  })), `Songs started every ${size / 60000} minutes through the session`)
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
    tip: `${hourString(hour)} – ${hourString((hour + 1) % 24)}: ${plural(byHour[hour], 'song')}`,
    label: labelled(i) ? hourString(hour) : '',
  })), 'Songs started in each hour of the evening, all time')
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
      tip: `${dateString(session[0].when, true)}: ${plural(session.length, 'song')}${seconds ? ` · ${durationString(seconds)}` : ''}`,
      label: labelled(i) || i === shown.length - 1 ? dateString(session[0].when) : '',
    }
  }), `Songs sung on each of the last ${shown.length} nights`)
}

/**
 * @param {YTKNSongStat[]} songs
 */
function songList(songs) {
  if (!songs.length) return ''
  return songs.map((song, i) => `
    <div class="ytkn-kiosk-row ytkn-stats-song">
      <span class="ytkn-stats-rank">${i + 1}</span>
      <span class="ytkn-kiosk-thumb"><img src="${Utils.videoImage(song.video.id, 'mqdefault')}" alt="" loading="lazy" /></span>
      <span class="ytkn-kiosk-row-text">
        <span class="ytkn-kiosk-row-title">${Utils.safeText(song.video.title)}</span>
        <span class="ytkn-kiosk-row-sub">${Utils.safeText(song.singers.slice(0, 3).join(', '))}${song.singers.length > 3 ? ` +${song.singers.length - 3}` : ''}</span>
      </span>
      <span class="ytkn-stats-times">${song.count}×</span>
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
  const who = entry => Utils.safeText(entry.item.name || Singers.EVERYONE)
  const title = entry => Utils.safeText(entry.item.video.title)

  if (sessions?.length > 1) {
    const biggest = sessions.reduce((best, session) => session.length > best.length ? session : best)
    card('history', 'Biggest night', plural(biggest.length, 'song'), dateString(biggest[0].when, true))
  }
  if (stats.longest) {
    card('restart', 'Marathon', Utils.clockString(Stats.seconds(stats.longest)), `${title(stats.longest)} · ${who(stats.longest)}`)
  }
  if (stats.highest) {
    card('up', 'Reaching high', `Up ${stats.highest.item.pitch}`, `${who(stats.highest)} · ${title(stats.highest)}`)
  }
  if (stats.lowest) {
    card('down', 'Going deep', `Down ${-stats.lowest.item.pitch}`, `${who(stats.lowest)} · ${title(stats.lowest)}`)
  }
  if (stats.fastest) {
    card('next', 'Speed demon', `${Number(stats.fastest.item.speed).toFixed(2)}×`, `${who(stats.fastest)} · ${title(stats.fastest)}`)
  }
  if (stats.duets || stats.group) {
    const parts = [stats.duets ? plural(stats.duets, 'duet') : '', stats.group ? `${stats.group} for everyone` : ''].filter(Boolean)
    card('group', 'Teamwork', `${Math.round((stats.duets + stats.group) / stats.songs * 100)}%`, `of songs had company: ${parts.join(', ')}`)
  }
  if (stats.keyChanges) {
    card('mic', 'Key changes', plural(stats.keyChanges, 'song'), `sung in a different key`)
  }
  return cards.length ? section('Awards', `<div class="ytkn-stats-awards">${cards.join('')}</div>`) : ''
}

/**
 * @param {number} count
 * @param {string} word
 */
function plural(count, word) {
  return `${count} ${word}${count === 1 ? '' : 's'}`
}

/**
 * @param {number} seconds
 * @param {boolean=} short For the tiles
 * @returns {string} e.g. "42 min" or "1 h 12 min" ("1h 12m" short)
 */
function durationString(seconds, short = false) {
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return short ? `${minutes}m` : `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (!(minutes % 60)) return short ? `${hours}h` : `${hours} h`
  return short ? `${hours}h ${minutes % 60}m` : `${hours} h ${minutes % 60} min`
}

/**
 * @param {number} when
 * @returns {string} e.g. "8:15 pm", in the browser's way
 */
function timeString(when) {
  return new Date(when).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/**
 * @param {number} hour 0 to 23
 * @returns {string} e.g. "9:00 pm" or "21:00", in the browser's way
 */
function hourString(hour) {
  return new Date(2000, 0, 1, hour).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}

/**
 * @param {number} when
 * @param {boolean=} long With the weekday
 */
function dateString(when, long = false) {
  return new Date(when).toLocaleDateString([], long
    ? { weekday: 'short', day: 'numeric', month: 'short' }
    : { day: 'numeric', month: 'short' })
}
