import { Queue } from './queue.mjs'
import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { Assets } from './assets.mjs'
import { State } from './state.mjs'
import { Alert } from './modal.mjs'
import { Dom } from './dom.mjs'
import { Player } from './player.mjs'
import { LogoSvg, WarningSvg } from './svg.mjs'
import { AddItemModal } from './views/add-item-modal.mjs'
import { QueueModal } from './views/queue-modal.mjs'
import { WelcomeModal } from './views/welcome-modal.mjs'

let runInterval = setInterval(async () => run(), Config.ON_INTERVAL)
let disconnectInterval;

async function init() {
  State.addChangeListener((newState, oldState) => {
    if (newState.on !== oldState.on) {
      clearInterval(runInterval)
      Dom.cleanup()

      if (newState.on) {
        runInterval = setInterval(async () => run(), Config.ON_INTERVAL)
      } else {
        run() // If it's not on, it just needs to run once
      }
    }
  })


  disconnectInterval = setInterval(async () => {
    if (await hasDisconnected()) runDisconnect()
  }, Config.OFF_INTERVAL)
}

function runDisconnect() {
  clearInterval(runInterval)
  clearInterval(disconnectInterval)
  Dom.cleanup()
  document.querySelectorAll(`ytd-masthead #end:not(.${Dom.classes.processed})`).forEach(headerEndElement => {
    headerEndElement.classList.add(Dom.classes.processed)
    headerEndElement.prepend(Utils.stringToDOM(`<div class="ytkn-page-header ytkn-state-off">
      <button class="ytkn-btn ytkn-btn-white" onclick="window.location.reload()">
        ${WarningSvg()}
        <span>Refresh</span>
      </button>
    </div>`))
  })
}

async function run() {
  if (await hasDisconnected()) return runDisconnect()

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
  const videoTags = [
    'ytd-video-renderer',
    'ytd-rich-grid-media',
    'ytd-compact-video-renderer',
    'ytd-playlist-video-renderer',
    'ytd-grid-video-renderer',
  ]
  const videoSelector = videoTags.map(tag => `${tag}:not(.${Dom.classes.processed})`).join(', ')
  const playlistTags = ['yt-lockup-view-model']
  const playlistSelector = playlistTags.map(tag => `${tag}:not(.${Dom.classes.processed})`).join(', ')
  
  document.querySelectorAll(videoSelector).forEach(element => {
    const isLive = !!element.querySelector('[aria-label="LIVE"], [is-live-video]')
    if (isLive) addBlockHoverElement(element, 'YouTube Karaoke Night does not support live videos')
    else addHoverElement(element)
  })
  document.querySelectorAll(playlistSelector).forEach(element => {
    addBlockHoverElement(element, 'YouTube Karaoke Night does not support playlists')
  })

  // Add Queue Button
  document.querySelectorAll(`ytd-masthead #end:not(.${Dom.classes.processed})`).forEach(headerEndElement => {
    headerEndElement.classList.add(Dom.classes.processed)
    headerEndElement.querySelector('.ytkn-state-off')?.remove()
    headerEndElement.prepend(Utils.stringToDOM(`<div class="ytkn-page-header">
      <button class="ytkn-btn" ytkn-action="launch">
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
    case 'YTD-GRID-VIDEO-RENDERER':
    case 'YTD-PLAYLIST-VIDEO-RENDERER': {
      const title = renderedElement.querySelector('#video-title')?.title
      const url = renderedElement.querySelector('#video-title').closest('a').getAttribute('href')
      const id = Utils.urlToID(url)
      const image = renderedElement.querySelector('ytd-thumbnail yt-image img')?.src
      const duration = Utils.durationStringToInt(renderedElement.querySelector('.ytd-thumbnail-overlay-time-status-renderer badge-shape').textContent.trim())
      return { title, url, id, image, duration }
    }
    default: {
      console.log('Unsupported tag:', renderedElement.tagName)
    }
  }
}

function addHoverElement(element) {
  element.classList.add(Dom.classes.processed, 'ytkn-selector')
  const hoverElement = Utils.stringToDOM(`
    <div class="ytkn-selector-hover">
      <div class="ytkn-selector-hover-inner"></div>
      <img src="${Assets.LOGO}" />
    </div>
  `)
  element.appendChild(hoverElement)
  hoverElement.addEventListener('click', () => {
    const video = getVideoDetailsFromElement(element)
    AddItemModal(video, listItem => Queue.add(listItem))
  })
}

function addBlockHoverElement(element, message) {
  element.classList.add(Dom.classes.processed, 'ytkn-block-selector')
  const hoverElement = Utils.stringToDOM(`<div class="ytkn-block-selector-hover"></div>`)
  element.appendChild(hoverElement)
  hoverElement.addEventListener('click', () => {
    Alert(message)
  })
}

async function hasDisconnected() {
  try {
    return await new Promise((resolve) => {
      chrome.runtime.sendMessage({ ping: true }, () => {
        // We need to check lastError even though we're don't care about the value.
        // This is so it doesn't throw an error
        if (chrome.runtime.lastError) {
          resolve(false)
        } else {
          resolve(false)
        }
      })
    })
  } catch (error) {
    console.log(true, 2)
    return true
  }
}

// Initalise extension
init()
