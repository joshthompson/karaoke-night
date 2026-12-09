import { Modal } from '../modal.mjs'
import { Playlists } from '../playlists.mjs'
import { Search } from '../search.mjs'
import { State } from '../state.mjs'
import { Icon } from '../svg.mjs'
import { Theme } from '../theme.mjs'
import { Utils } from '../utils.mjs'
import { t } from '../i18n.mjs'
import { YouTubeApi } from '../youtube-api.mjs'

/**
 * Adding a playlist to the search panel's Playlists: one of the user's own
 * (if they're signed in to YouTube), one found by searching, or one whose
 * link (or ID) is pasted in. In the Kiosk's light or dark colours.
 *
 * Each listed one already there has a tick, which takes it off again.
 *
 * @param {() => void} onChange Called after each one's added or taken off
 * @returns {Promise<HTMLDialogElement>}
 */
export async function AddPlaylistModal(onChange) {
  const [state, signedIn] = await Promise.all([State.load(), YouTubeApi.signedIn()])
  const modal = Modal(`
    <form class="ytkn-add ytkn-add-playlist">
      <h2 class="ytkn-confirm-title">${t('playlistAddTitle')}</h2>
      <input class="ytkn-add-input" name="query" type="search" placeholder="${t('playlistSearchPlaceholder')}" autocomplete="off" />
      <div class="ytkn-add-playlist-list"></div>
      <footer class="ytkn-add-actions">
        <span class="ytkn-add-spacer"></span>
        <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${t('done')}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modal.classList.add('ytkn-themed')
  modal.setAttribute('ytkn-theme', Theme.resolve(state))

  const input = /** @type {HTMLInputElement} */ (modal.querySelector('input'))
  const list = modal.querySelector('.ytkn-add-playlist-list')
  /** @type {import('../search.mjs').YTKNPlaylistInfo[]} What's listed now */
  let shown = []
  /** @type {AbortController | null} */
  let controller = null

  /**
   * @param {string} heading
   * @param {import('../search.mjs').YTKNPlaylistInfo[] | null} playlists null while they load
   * @param {string=} empty What to say if there are none
   */
  const render = async (heading, playlists, empty = t('playlistNoneFound')) => {
    shown = playlists ?? []
    const current = await State.load()
    const rows = shown.map((playlist, i) => {
      const sub = [playlist.channel, playlist.count].filter(Boolean).map(text => Utils.safeText(text)).join(' · ')
      return `
        <button type="button" class="ytkn-kiosk-row ytkn-kiosk-result" ytkn-index="${i}">
          <span class="ytkn-kiosk-thumb">
            ${playlist.image ? `<img src="${Utils.safeText(playlist.image)}" alt="" loading="lazy" />` : ''}
            <span class="ytkn-kiosk-thumb-playlist">${Icon('queue')}</span>
          </span>
          <span class="ytkn-kiosk-row-text">
            <span class="ytkn-kiosk-row-title">${Utils.safeText(playlist.title)}</span>
            ${sub ? `<span class="ytkn-kiosk-row-sub">${sub}</span>` : ''}
          </span>
          <span class="ytkn-kiosk-row-add"></span>
        </button>
      `
    }).join('')
    list.innerHTML = `
      ${heading ? `<h3 class="ytkn-kiosk-heading">${heading}</h3>` : ''}
      ${playlists === null ? `<div class="ytkn-kiosk-empty">${t('loading')}</div>` : rows || `<div class="ytkn-kiosk-empty">${empty}</div>`}
    `
    list.querySelectorAll('[ytkn-index]').forEach(row => {
      markAdded(row, Playlists.isShown(current, shown[Number(row.getAttribute('ytkn-index'))].id))
    })
  }

  /**
   * A tick if it's in the search panel's Playlists (to take it off), or a plus
   * @param {Element} row
   * @param {boolean} added
   */
  const markAdded = (row, added) => {
    row.classList.toggle('ytkn-kiosk-added', added)
    row.setAttribute('aria-pressed', String(added))
    row.setAttribute('title', added ? t('playlistRemove') : t('playlistAdd'))
    row.querySelector('.ytkn-kiosk-row-add').innerHTML = Icon(added ? 'check' : 'add')
  }

  /**
   * Lists playlists as they come, unless something else has been asked for since
   * @param {string} heading
   * @param {(signal: AbortSignal) => Promise<import('../search.mjs').YTKNPlaylistInfo[]>} find
   * @param {string=} empty
   */
  const show = async (heading, find, empty) => {
    controller?.abort()
    const mine = new AbortController()
    controller = mine
    render(heading, null)
    try {
      const playlists = await find(mine.signal)
      if (controller === mine) render(heading, playlists, empty)
    } catch (error) {
      if (controller !== mine) return
      console.log('YTKN Playlists', error)
      render(heading, [], t('searchFailed'))
    }
  }

  /** What's there before anything's typed: the user's own, or how to find one */
  const showStart = () => {
    if (signedIn) show(t('playlistYours'), signal => Search.myPlaylists({ signal }))
    else {
      controller?.abort()
      render('', [], t('playlistSignInHint'))
    }
  }

  const search = () => {
    const query = input.value.trim()
    if (!query) return showStart()
    const linked = Search.linkedPlaylistId(query)
    if (linked) {
      return show('', async signal => {
        const found = await Search.playlist(linked, { signal })
        return found ? [found.info] : []
      }, t('playlistCouldNotLoad'))
    }
    show(t('searchResults'), signal => Search.playlists(query, { signal }))
  }

  let debounce
  input.addEventListener('input', () => {
    clearTimeout(debounce)
    debounce = setTimeout(search, 400)
  })

  list.addEventListener('click', async event => {
    const row = event.target.closest('[ytkn-index]')
    const playlist = row && shown[Number(row.getAttribute('ytkn-index'))]
    if (!playlist || row.hasAttribute('ytkn-busy')) return
    row.setAttribute('ytkn-busy', '')
    const added = row.classList.contains('ytkn-kiosk-added')
    if (added) await Playlists.remove(playlist.id)
    else await Playlists.add(playlist)
    markAdded(row, !added)
    row.removeAttribute('ytkn-busy')
    onChange()
  })

  // Enter in the box searches straight away (rather than closing)
  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    event.preventDefault()
    clearTimeout(debounce)
    search()
  })

  // (YouTube's content security policy blocks inline handlers like onsubmit)
  modal.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    controller?.abort()
    modal.remove()
  })
  modal.addEventListener('ytkn-modal-close', () => controller?.abort())

  showStart()
  input.focus()
  return modal
}
