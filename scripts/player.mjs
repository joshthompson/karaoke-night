import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { Dom } from './dom.mjs'
import { State } from './state.mjs'
import { Modal } from './modal.mjs'

export const Player = {
  /**
   * @type {boolean}
   */
  active: false,

  /**
   * @type {HTMLElement}
   */
  containerElement: null,
  /**
   * @type {HTMLVideoElement}
   */
  videoElement: null,

  /**
   * @type {HTMLDivElement}
   */
  bannerElement: null,

  /**
   * @type {HTMLAnchorElement}
   */
  nextButtonElement: null,

  /**
   * @type {HTMLAnchorElement}
   */
  fsButtonElement: null,

  /**
   * If player mode is starting, initiates the player experience
   */
  init() {
    setInterval(async () => {
      const state = await State.load()
      if (!state.on) return

      if (!Player.active) {
        const queue = await Queue.load()
        const containerElement = document.querySelector(`#player-container:has(#ytd-player):not(.${Dom.classes.proccessed})`)
        const isPlayer = window.location.hash === `#${Config.PLAYER_HASH}`
        const currentItem = queue.items[0]
        const currentId = Utils.urlToID()

        if (containerElement && isPlayer && currentItem?.video.id === currentId) {
          console.log('YTKN Player Initiated')
          containerElement.classList.add(Dom.classes.proccessed, 'ytkn-player-container')
          Queue.setActive(0)
          Player.active = true
          Player.containerElement = containerElement
          Player.videoElement = containerElement.querySelector('video')
          Player.nextButtonElement = containerElement.querySelector('.ytp-next-button')
          Player.fsButtonElement = containerElement.querySelector('.ytp-fullscreen-button')
          Player.setSpeed(currentItem)
          Player.hijackButtons()
          Player.addQueueBanner()
          Player.addEventListeners()
        }
      }
    }, Config.INTERVAL)
  },

  async addQueueBanner() {
    const queue = await Queue.load()
    Player.bannerElement = createQueueBanner(queue)
    Player.containerElement.append(Player.bannerElement)
  },

  setSpeed(item) {
    Player.videoElement.playbackRate = parseFloat(item.speed) || 1
  },

  hijackButtons() {
    const clonedNextButtonElement = Player.nextButtonElement.cloneNode(true)
    Player.nextButtonElement.parentNode.replaceChild(clonedNextButtonElement, Player.nextButtonElement)
    Player.nextButtonElement = clonedNextButtonElement
    Player.nextButtonElement.removeAttribute('href')

    Player.nextButtonElement.addEventListener('click', async (event) => {
      event.stopPropagation()
      event.preventDefault()
      Queue.next()
    })

    const clonedFsButtonElement = Player.fsButtonElement.cloneNode(true)
    Player.fsButtonElement.parentNode.replaceChild(clonedFsButtonElement, Player.fsButtonElement)
    Player.fsButtonElement = clonedFsButtonElement
    Player.fsButtonElement.removeAttribute('href')
    const offset = 12
    const size = 36
    Player.fsButtonElement.title = 'Close Karaoke Player'
    Player.fsButtonElement.querySelector('svg').innerHTML = `
      <path
        d="M${offset} ${offset}L${size - offset} ${size - offset}M${offset} ${size - offset}L${size - offset} ${offset}"
        stroke="rgb(255, 255, 255)" stroke-width="2"
      />
    `

    Player.fsButtonElement.addEventListener('click', async (event) => {
      event.stopPropagation()
      event.preventDefault()
      Queue.setActive(0, false)
      Utils.youtubeNavigate('/')
    })

    Dom.hideElement(
      Player.containerElement.querySelector('.ytp-autonav-toggle'),
      Player.containerElement.querySelector('.ytp-subtitles-button'),
      Player.containerElement.querySelector('.ytp-settings-button'),
      Player.containerElement.querySelector('.ytp-miniplayer-button'),
      Player.containerElement.querySelector('.ytp-pip-button'),
      Player.containerElement.querySelector('.ytp-size-button'),
      Player.containerElement.querySelector('.ytp-remote-button'),
    )
  },

  addEventListeners() {
    Queue.addChangeListener(() => updateQueueBanner())
    Player.videoElement.addEventListener('timeupdate', async () => {
      updateQueueBanner()
      // If song is "over" skip to next song to stop YouTube autoplaying triggering
      if (Player.videoElement.currentTime > Player.videoElement.duration - Config.VIDEO_END_BUFFER) {
        const queue  = await Queue.load()
        if (queue.items.length > 1) {
          Queue.next()
        } else {
          Player.videoElement.pause()
          Queue.removeItem(0)
          Modal.nothingQueuedModal()
        }
      }
    })
    Player.videoElement.addEventListener('ended', () => Queue.next())
  },
}

/**
 * @param {YTKNQueue} queue
 * @returns {HTMLElement} The newly created queue banner element
 */
function createQueueBanner() {
  const bannerElement = document.createElement('div')
  bannerElement.classList.add('ytkn-up-next')
  updateQueueBanner()
  return bannerElement
}


async function updateQueueBanner() {
  const queue = await Queue.load()
  const videoElement = document.querySelector('#ytd-player video')
  const remainingTime = videoElement
    ? videoElement.duration - videoElement.currentTime - Config.VIDEO_END_BUFFER
    : 60 // Estimate a minute if no video
  const currentPlaybackRate = videoElement ? videoElement.playbackRate : 1
  let totalDuration = remainingTime / currentPlaybackRate
  const upNextItems = queue.items.slice(1, 1 + 5)

  if (upNextItems.length === 0) {
    const time = Utils.timeRemainingString(totalDuration)
    Player.bannerElement.innerHTML = `
      <div class="ytkn-up-next-item ytkn-up-next-empty">
        <span class="ytkn-up-next-name">Nothing queued!</span>
        <span class="ytkn-up-next-time">${time}</span>
      </div>
    `
  }

  else {
    Player.bannerElement.innerHTML = upNextItems.map(({ name, video: { duration }, speed }) => {
      const time = Utils.timeRemainingString(totalDuration)
      totalDuration += (duration - Config.VIDEO_END_BUFFER) / speed
      return `<div class="ytkn-up-next-item">
        <span class="ytkn-up-next-name">${Utils.safeText(name) ?? '-'}</span>
        <span class="ytkn-up-next-time">${time}</span>
      </div>`
    }).join('')
  }
}
