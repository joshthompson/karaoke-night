import { Queue } from './queue.mjs'
import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { Assets } from './assets.mjs'
import { State } from './state.mjs'
import { Alert } from './modal.mjs'
import { Dom } from './dom.mjs'
import { Player } from './player.mjs'
import { LogoSvg } from './logo.svg.mjs'
import { AddItemModal } from './views/add-item-modal.mjs'
import { QueueModal } from './views/queue-modal.mjs'
import { WelcomeModal } from './views/welcome-modal.mjs'

async function init() {
  let interval = setInterval(async () => run(), Config.ON_INTERVAL)
  State.addChangeListener((newState, oldState) => {
    if (newState.on !== oldState.on) {
      clearInterval(interval)
      Dom.cleanup()

      if (newState.on) {
        interval = setInterval(async () => run(), Config.ON_INTERVAL)
      } else {
        run() // If it's not on, it just needs to run once
      }
    }
  })
}

async function run() {
  Player.run()

  const state = await State.load()

  if (!state.on) {
    document.querySelectorAll(`ytd-masthead #end:not(.${Dom.classes.processed})`).forEach(headerEndElement => {
      headerEndElement.classList.add(Dom.classes.processed)
      headerEndElement.prepend(Utils.stringToDOM(`<div class="ytkn-page-header ytkn-state-off">
        <button class="ytkn-btn ytkn-btn-white" ytkn-action="start-session">
          ${LogoSvg()}
          <span>Karaoke</span>
        </button>
      </div>`))
      headerEndElement.querySelector('[ytkn-action=start-session]').addEventListener('click', () => {
        WelcomeModal()
      })
    })
    return
  }

  // Add track selectors
  const trackTags = ['ytd-video-renderer', 'ytd-rich-grid-media', 'ytd-compact-video-renderer', 'ytd-playlist-video-renderer']
  const trackSelector = trackTags.map(tag => `${tag}:not(.${Dom.classes.processed})`).join(', ')
  document.querySelectorAll(trackSelector).forEach(trackSelectorElement => {
    trackSelectorElement.classList.add(Dom.classes.processed, 'ytkn-selector')

    const hoverElement = Utils.stringToDOM(`
      <div class="ytkn-selector-hover">
        <div class="ytkn-selector-hover-inner"></div>
        <img src="${Assets.LOGO}" />
      </div>
    `)
    trackSelectorElement.appendChild(hoverElement)
    hoverElement.addEventListener('click', () => {
      const video = getVideoDetailsFromElement(trackSelectorElement)
      AddItemModal(video, listItem => Queue.add(listItem))
    })
  })

  // Block playlists for being selected
  const playlistTags = ['yt-lockup-view-model']
  const playlistSelector = playlistTags.map(tag => `${tag}:not(.${Dom.classes.processed})`).join(', ')
  document.querySelectorAll(playlistSelector).forEach(playlistSelectorElement => {
    playlistSelectorElement.classList.add(Dom.classes.processed, 'ytkn-block-selector')
    const hoverElement = Utils.stringToDOM(`<div class="ytkn-block-selector-hover"></div>`)
    playlistSelectorElement.appendChild(hoverElement)
    hoverElement.addEventListener('click', () => {
      Alert('YouTube Karaoke Night does not support playlists')
    })
  })

  // Add Queue Button
  document.querySelectorAll(`ytd-masthead #end:not(.${Dom.classes.processed})`).forEach(headerEndElement => {
    headerEndElement.classList.add(Dom.classes.processed)
    headerEndElement.querySelector('.ytkn-state-off')?.remove()
    headerEndElement.prepend(Utils.stringToDOM(`<div class="ytkn-page-header">
      <button class="ytkn-btn"  ytkn-action="launch">
          ${LogoSvg()}
        <span>Player</span>
      </button>
      <button class="ytkn-btn" ytkn-action="queue">
          ${LogoSvg()}
        <span>Queue</span>
      </button>
      <button class="ytkn-btn" ytkn-action="end-session">
          ${LogoSvg()}
        <span>End</span>
      </button>
    </div>`))
    headerEndElement.querySelector('[ytkn-action=launch]').addEventListener('click', () => Queue.start())
    headerEndElement.querySelector('[ytkn-action=queue]').addEventListener('click', () => QueueModal())
    headerEndElement.querySelector('[ytkn-action=end-session]').addEventListener('click', () => {
      State.save({ ...state, on: false })
      Dom.cleanup()
      // window.location.reload()
    })
  })
  Dom.hideElement(document.querySelector('#buttons'))
}

/**
 * @param renderedElement {HTMLElement} 
 * @returns {YTKNVideo}
 */
function getVideoDetailsFromElement(renderedElement) {
  if (!renderedElement) return null

  switch (renderedElement.tagName) {
    case 'YTD-VIDEO-RENDERER': {
      const title = renderedElement.querySelector('#video-title yt-formatted-string')?.textContent
      const url = renderedElement.querySelector('a#video-title').getAttribute('href')
      const id = Utils.urlToID(url)
      const image = renderedElement.querySelector('ytd-thumbnail yt-image img')?.src
      const duration = Utils.durationStringToInt(renderedElement.querySelector('.ytd-thumbnail-overlay-time-status-renderer badge-shape').textContent.trim())
      return { title, url, id, image, duration }
    }
    case 'YTD-RICH-GRID-MEDIA': {
      const title = renderedElement.querySelector('#video-title-link yt-formatted-string')?.textContent
      const url = renderedElement.querySelector('a#video-title-link').getAttribute('href')
      const id = Utils.urlToID(url)
      const image = renderedElement.querySelector('ytd-thumbnail yt-image img')?.src
      const duration = Utils.durationStringToInt(renderedElement.querySelector('.ytd-thumbnail-overlay-time-status-renderer badge-shape').textContent.trim())
      console.log( { title, url, id, image, duration })
      return { title, url, id, image, duration }
    }
    case 'YTD-COMPACT-VIDEO-RENDERER': {
      const title = renderedElement.querySelector('#video-title').getAttribute('title')
      const url = renderedElement.querySelector('#video-title').closest('a').getAttribute('href')
      const id = Utils.urlToID(url)
      const image = renderedElement.querySelector('ytd-thumbnail yt-image img')?.src
      const duration = Utils.durationStringToInt(renderedElement.querySelector('.ytd-thumbnail-overlay-time-status-renderer badge-shape').textContent.trim())
      return { title, url, id, image, duration }
    }
    case 'YTD-PLAYLIST-VIDEO-RENDERER': {
      const title = renderedElement.querySelector('#video-title')?.title
      const url = renderedElement.querySelector('#video-title').closest('a').getAttribute('href')
      const id = Utils.urlToID(url)
      const image = renderedElement.querySelector('ytd-thumbnail yt-image img')?.src
      const duration = Utils.durationStringToInt(renderedElement.querySelector('.ytd-thumbnail-overlay-time-status-renderer badge-shape').textContent.trim())
      console.log({ title, url, id, image, duration })
      return { title, url, id, image, duration }
    }
    default: {
      console.log('Unsupported tag:', renderedElement.tagName)
    }
  }
}

// Initalise extension
init()
