import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { Dom } from './dom.mjs'
import { State } from './state.mjs'
import { Modal } from './modal.mjs'
import { Assets } from './assets.mjs'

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
          Player.startSong(currentItem)
          Player.addQueueBanner()
          Player.addEventListeners()
        }
      }
    }, Config.INTERVAL)
  },

  /**
   * @param {YTKNQueueItem} item 
   */
  async startSong(item) {
    if (item.position === 0) {
      Player.videoElement.pause()
      // Show screen
      const titleCardElement = Utils.stringToDOM(`
        <div class="ytkn-title-card">
          <div class="ytkn-title-card-inner">
            <div class="ytkn-title-card-title">YouTube Karaoke Night</div>
            <div class="ytkn-title-card-presenting">― Presenting ―</div>
            <div class="ytkn-title-card-song">${item.video.title}</div>
            <div class="ytkn-title-card-name"><small>by</small> ${item.name}</div>
            <div class="ytkn-title-card-countdown">
              Starting in <span class="ytkn-title-card-countdown-number">5</span>...
            </div>
          </div>
        </div>
      `)
      document.body.append(titleCardElement)
      const audioElement = Utils.stringToDOM(`<audio src="${Assets.JINGLE}" autoplay />`)
      document.body.append(audioElement)

      const counter = titleCardElement.querySelector('.ytkn-title-card-countdown-number')
      setTimeout(() => {
        counter.innerHTML = '4'
        Utils.say('Next up we have ' + formatNameList(item.name))
      }, 1000)
      setTimeout(() => {
        counter.innerHTML = '3'
        Utils.say('3')
      }, 2000)
      setTimeout(() => {
        counter.innerHTML = '2'
        Utils.say('2')
      }, 3000)
      setTimeout(() => {
        counter.innerHTML = '1'
        Utils.say('1')
      }, 4000)
      setTimeout(() => {
        titleCardElement.remove()
        audioElement.remove()
        Player.videoElement.currentTime = 0.01
        Player.videoElement.play()
      }, 5000)
    }
  },

  async addQueueBanner() {
    Player.bannerElement = Utils.stringToDOM('<div class="ytkn-up-next"></div>')
    Player.containerElement.append(Player.bannerElement)
    updateQueueBanner()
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

function formatNameList(nameString) {
  const names = nameString.split(' + ')
  if (names.length === 1) {
    return names[0]
  } else if (names.length === 2) {
    return names.join(' and ')
  } else {
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
  }
}
