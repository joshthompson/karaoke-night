import { Config } from './config.mjs'
import { Queue } from './queue.mjs'
import { Utils } from './utils.mjs'
import { Dom } from './dom.mjs'
import { State } from './state.mjs'
import { Assets } from './assets.mjs'
import { EmptyQueueModal } from './views/empty-queue-modal.mjs'

export const Player = {
  /**
   * @type {boolean}
   */
  active: false,

  /**
   * @type {boolean}
   */
  ended: false,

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
  async run() {
    const state = await State.load()
    if (!state.on) return

    if (!Player.active) {
      let queue = await Queue.load()
      const containerElement = document.querySelector(`#player-container:has(#ytd-player):not(.${Dom.classes.proccessed})`)
      const isPlayer = window.location.hash === `#${Config.PLAYER_HASH}`
      const currentId = Utils.urlToID()

      if (isPlayer && queue.items.length === 0) {
        Player.active = true
        queue = await Queue.add({
          name: 'Everyone',
          speed: 1,
          video: Utils.currentVideo(),
        })
      }
      const currentItem = queue.items[0]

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
  },

  /**
   * @param {YTKNQueueItem} item 
   */
  async startSong(item) {
    Player.ended = false
    if (item.position < 2) {
      Player.videoElement.pause()
      // Show screen
      const titleCardElement = Utils.stringToDOM(`
        <div class="ytkn-title-card">
          <div class="ytkn-title-card-inner">
            <div class="ytkn-title-card-title">YouTube Karaoke Night</div>
            <div class="ytkn-title-card-presenting">― Presenting ―</div>
            <div class="ytkn-title-card-song">${item.video.title}</div>
            <div class="ytkn-title-card-name"><small>Performed by</small> ${item.name || Config.DEFAULT_SINGER}</div>
            <div class="ytkn-title-card-countdown">
              In <span class="ytkn-title-card-countdown-number">5</span>...
            </div>
          </div>
        </div>
      `)
      document.body.append(titleCardElement)
      const audioElement = Utils.stringToDOM(`<audio src="${Assets.JINGLE}" autoplay />`)
      document.body.append(audioElement)

      const counterContainer = titleCardElement.querySelector('.ytkn-title-card-countdown')
      const counter = titleCardElement.querySelector('.ytkn-title-card-countdown-number')

      
      setTimeout(() => {
        counter.innerHTML = '4'
        const intro = Utils.say('Next up we have ' + (formatNameList(item.name) || Config.DEFAULT_SINGER))

        intro.addEventListener('end', () => {
          counterContainer.classList.add('ytkn-title-card-countdown-active')
          counter.innerHTML = '3'
          Utils.say('In 3')
          setTimeout(() => {
            counterContainer.innerHTML = '2'
            counterContainer.animate([{ opacity: 0, scale: 3 }, { opacity: 1, scale: 1 }], { duration: 500 })
            Utils.say('2')
          }, 1000)
          setTimeout(() => {
            counterContainer.innerHTML = '1!'
            counterContainer.animate([{ opacity: 0, scale: 5 }, { opacity: 1, scale: 1 }], { duration: 500 })
            Utils.say('1')
          }, 2000)
          setTimeout(() => {
            titleCardElement.remove()
            audioElement.remove()
            Player.videoElement.currentTime = 0.01
            Player.videoElement.play()
          }, 3000)
        })
      }, 1000)
    } else {
      // Resume song
      Player.videoElement.currentTime = item.position
      Player.videoElement.play()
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
      const queue = await Queue.load()
      updateQueueBanner(queue)
      updateVideoPosition(queue)
      // If song is "over" skip to next song to stop YouTube autoplaying triggering

      if (Player.videoElement.currentTime > Player.videoElement.duration - Config.VIDEO_END_BUFFER) {
        songEnded()
      }
    })
    Player.videoElement.addEventListener('ended', () => {
      songEnded()
    })
  },
}

async function songEnded() {
  Player.videoElement.pause()
  if (!Player.ended) {
    Player.ended = true
    const queue = await Queue.load()

    if (queue.items.length > 1) {
      await Queue.next()
    } else {
      await Queue.removeItem(0)
      await EmptyQueueModal()
    }
  }
}

/**
 * @param {YTKNQueue=} queue 
 */
async function updateQueueBanner(queue) {
  queue = queue ?? await Queue.load()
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
        <span class="ytkn-up-next-name">${Utils.safeText(name) || Config.DEFAULT_SINGER}</span>
        <span class="ytkn-up-next-time">${time}</span>
      </div>`
    }).join('')
  }
}

/**
 * @param {YTKNQueue} queue 
 */
async function updateVideoPosition(queue) {
  if (! queue.items[0]) return
  queue.items[0].position = Player.videoElement.currentTime
  await Queue.save(queue)
}

function formatNameList(nameString) {
  const names = nameString.split(Config.SINGER_LIST_SPLIT)
  if (names.length === 1) {
    return names[0]
  } else if (names.length === 2) {
    return names.join(' and ')
  } else {
    return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1]
  }
}
