import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'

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
   * If player mode is starting, initiates the player experience
   */
  init() {
    setInterval(async () => {
      if (!Player.active) {
        const queue = await Queue.load()
        const containerElement = document.querySelector(`#player-container:has(#ytd-player):not(.${Config.PROCESSED})`)
        const isPlayer = window.location.hash === `#${Config.PLAYER_HASH}`
        const firstId = queue.items[0]?.video.id
        const currentId = Utils.urlToID()

        if (containerElement && isPlayer && firstId === currentId) {
          console.log('YTKN Player Initiated')
          containerElement.classList.add(Config.PROCESSED)
          Queue.setActive(0)
          Player.active = true
          Player.containerElement = containerElement
          Player.videoElement = containerElement.querySelector('video')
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

  addEventListeners() {
    Queue.addChangeListener(() => {
      updateQueueBanner()
    })
    Player.videoElement.addEventListener('timeupdate', () => {
      updateQueueBanner()
    })
    Player.videoElement.addEventListener('ended', () => {
      console.log('ended')
      // Remove active song from queue
      // navigate to next song
    })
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
  const remainingTime = videoElement ? videoElement.duration - videoElement.currentTime : 60 // Estimate a minute if no video
  let totalDuration = remainingTime
  Player.bannerElement.innerHTML = queue.items.slice(1, 3).map(({ name, duration }) => {
    const mins = Math.ceil(totalDuration / 60)
    totalDuration += duration ?? 180 // If can not get duration, estimate 3 mins
    return `<div class="ytkn-up-next-item">
      <span class="ytkn-up-next-name">${name ?? '-'}</span>
      <span class="ytkn-up-next-time">${mins === 1 ? '1 min' : `${mins} mins`}</span>
    </div>`
  }).join('')
}
