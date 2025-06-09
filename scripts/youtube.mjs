import { Queue } from './queue.mjs'
import { Config } from './config.mjs'
import { Utils } from './utils.mjs'
import { Player } from './player.mjs'

async function init() {
  const queue = await Queue.load()
  console.log('Queue loaded', queue)

  Player.init()

  setInterval(() => {
    // Add track selectors
    const tags = ['ytd-video-renderer', 'ytd-rich-grid-media', 'ytd-compact-video-renderer', 'ytd-playlist-video-renderer']
    const selector = tags.map(tag => `${tag}:not(.${Config.PROCESSED})`).join(', ')
    document.querySelectorAll(selector).forEach(trackSelectorElement => {
      trackSelectorElement.classList.add(Config.PROCESSED, 'ytkn-selector')

      const hoverElement = stringToDOM(`
        <div class="ytkn-selector-hover">
          <div class="ytkn-selector-hover-inner"></div>
          <img src="${Config.LOGO}" />
        </div>
      `)
      trackSelectorElement.appendChild(hoverElement)
      hoverElement.addEventListener('click', () => {
        const video = getVideoDetailsFromElement(trackSelectorElement)
        Dialog.createAddItem(video, listItem => Queue.add(listItem))
      })
    })

    // Add Queue Button
    document.querySelectorAll(`ytd-masthead #end:not(.${Config.PROCESSED})`).forEach(headerEndElement => {
      headerEndElement.classList.add(Config.PROCESSED)
      headerEndElement.prepend(stringToDOM(`<div class="ytkn-page-header">
        <button class="ytkn-btn ytkn-launch-btn">Launch Karaoke</button>
        <button class="ytkn-btn ytkn-queue-btn">Karaoke Queue</button>
      </div>`))
      headerEndElement.querySelector('.ytkn-launch-btn').addEventListener('click', () => Queue.start())
      headerEndElement.querySelector('.ytkn-queue-btn').addEventListener('click', () => Dialog.createQueueModal())
    })
    document.querySelectorAll('#buttons ytd-button-renderer').forEach(headerButton => headerButton.remove())
  }, Config.INTERVAL)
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

/**
 * @param {string} html
 * @returns {HTMLElement}
 */
function stringToDOM(html) {
  const parent = document.createElement('div')
  parent.innerHTML = html
  return parent.children[0]
}

const Dialog = {
  /**
   * @param {string} html
   * @param {string=} className
   * @returns {HTMLDialogElement}
   */
  create(html, className = undefined) {
    const dialogElement = document.createElement('dialog')
    dialogElement.classList.add('ytkn-modal', className)
    dialogElement.innerHTML = html
    dialogElement.addEventListener('click', event => {
      if (event.target === dialogElement) {
        dialogElement.remove()
      }
    })
    return dialogElement
  },

  /**
   * @param {YTKNVideo} video 
   * @param {YTKNQueueItemCallback=} success
   * @returns {Promise<HTMLDialogElement>}
   */
  async createAddItem(video, success) {
    const dialogElement = Dialog.create(`
      <img src="${video.image}" title="${video.title}" alt="${video.title}" />
      <h2 class="ytkn-modal-title">${video.title}</h2>
      <form onsubmit="return false" class="ytkn-modal-content">
        <div class="ytkn-field">
          <label>Singer</label>
          <input name="singer" autocomplete="off" />
        </div>
        <div class="ytkn-field">
          <label>Playback speed (<output id="ytkn-speed-output">1.00</output>x)</label>
          <input type="range" name="speed" value="1" min="0.25" max="2" step="0.05" />
        </div>
        <div class="ytkn-modal-actions">
          <button class="ytkn-btn ytkn-modal-dismiss">Cancel</button>
          <a href="${video.url}" class="ytkn-btn">►</a>
          <button type="submit" class="ytkn-btn ytkn-btn-primary">Add to queue</button>
        </div>
      </form>
    `)

    dialogElement.querySelector('[name=speed]').addEventListener('input', event => {
      dialogElement.querySelector('#ytkn-speed-output').innerHTML = parseFloat(event.target.value).toFixed(2)
    })

    const submit = () => {
      const { singer, speed } = Object.fromEntries(new FormData(dialogElement.querySelector('form')))
      success?.({ name: singer, speed: parseFloat(speed), video, active: false })
      dialogElement.remove()
    }

    dialogElement.querySelector('input').addEventListener('keydown', event => event.key === 'Enter' && submit())
    dialogElement.querySelector('button[type=submit]').addEventListener('click', () => submit())
    dialogElement.querySelector('.ytkn-modal-dismiss').addEventListener('click', () => dialogElement.remove())

    document.body.appendChild(dialogElement)
    dialogElement.showModal()
    return dialogElement
  },

  /**
   * @param {YTKNVideo} video 
   * @param {YTKNQueueItemCallback=} success
   * @returns {Promise<HTMLDialogElement>}
   */
  async createQueueModal() {
    const queue = await Queue.load()
    const dialogElement = Dialog.create(`
      <h2>Queue</h2>
      ${queue.items.length === 0 ? '<div>No songs queued</div>' : ''}
      <div class="ytkn-queue-list">
        ${queue.items.map((item, i) => `
          <div class="ytkn-queue-list-item">
            <div>${i + 1}</div>
            <div class="ytkn-queue-list-item-name">${item.name}</div>
            <div>${item.video.title}</div>
            <div><button class="ytkn-icon-btn" ytkn-remove="${i}">×</button></div>
          </div>
        `).join('')}
      </div>
    `, 'ytkn-queue-modal')
    dialogElement.querySelectorAll('[ytkn-remove]').forEach(
      element => element.addEventListener('click', async () => {
        await Queue.removeItem(parseInt(element.getAttribute('ytkn-remove')))
        dialogElement.remove()
        Dialog.createQueueModal(queue)
      },
    ))
    document.body.appendChild(dialogElement)
    dialogElement.showModal()
    return dialogElement
  }
}

// Initalise extension
init()
