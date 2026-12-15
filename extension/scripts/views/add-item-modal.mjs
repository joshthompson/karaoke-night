import { Config } from '../config.mjs'
import { Modal } from '../modal.mjs'
import { MAX_PITCH } from '../pitch.mjs'
import { clampLyrics, LYRICS_STEP, LyricsMemory, MAX_LYRICS } from '../lyrics.mjs'
import { Singers } from '../singers.mjs'
import { State } from '../state.mjs'
import { Icon } from '../svg.mjs'
import { Theme } from '../theme.mjs'
import { Utils } from '../utils.mjs'
import { t } from '../i18n.mjs'
import { InfoButton } from '../info-tip.mjs'

const SPEED_STEP = 0.05

/**
 * Adding a song to the queue: who's singing it, and its speed, key and
 * delay. Or changing them for a song that's queued already (options.item).
 * In the Kiosk's light or dark colours, wherever it's opened.
 *
 * Singers are picked by tapping them (several for a duet). Everyone is a
 * group of its own, so picking it clears the others and the other way round.
 * With nobody picked, it's Somebody's song (see Singers.label).
 * Someone new can be typed in, and joins the roster when the song is queued.
 *
 * @param {YTKNVideo} video
 * @param {YTKNQueueItemCallback=} success
 * @param {{ submitLabel?: string, item?: YTKNQueueItem, requester?: YTKNRequester, compact?: boolean }=} options submitLabel: in place of "Add to queue".
 *   item: a song in the queue, to start from its singers and settings.
 *   requester: the guest who asked for it, with song requests (see
 *   withRequesters in requests.mjs): their picture and name are shown, to
 *   tell which of the singers they are.
 *   compact: for one screen's drawer (see one-screen.mjs), over it rather
 *   than the song: who's singing, then the speed, key and lyrics tucked
 *   away (most guests leave them be, though they're open when changing a
 *   song in the queue), and no Preview, which would play the song
 *   somewhere else
 * @returns {Promise<HTMLDialogElement>}
 */
export async function AddItemModal(video, success, { submitLabel = t('addToQueue'), item, requester, compact = false } = {}) {
  const [state, roster, avatars, rememberedLyrics] = await Promise.all([
    State.load(), Singers.list(), Singers.avatars(), LyricsMemory.get(video.id),
  ])

  /** Names on offer, in order: the roster, then anyone typed in */
  const names = [...roster]
  /** @type {string[]} Who's singing, in the order they were picked */
  let picked = []
  let speed = 1
  let pitch = 0
  /** Seconds to move the lyrics (see lyrics.mjs): as last time this video was queued */
  let lyrics = rememberedLyrics
  if (item) {
    // Its singers, as they are on offer (anyone not on the roster joins the end)
    picked = Singers.split(item.name).map(name => {
      const known = names.find(other => other.toLowerCase() === name.toLowerCase() || (Singers.isEveryone(name) && Singers.isEveryone(other)))
      if (!known) names.push(name)
      return known ?? name
    })
    speed = parseFloat(String(item.speed)) || 1
    pitch = item.pitch ?? 0
    lyrics = clampLyrics(item.lyrics)
  }

  const meta = [video.channel, video.duration ? Utils.clockString(video.duration) : '']
    .filter(Boolean).map(text => Utils.safeText(text)).join(' · ')

  const modalElement = Modal(`
    <form class="ytkn-add">
      <header class="ytkn-add-header">
        <img class="ytkn-add-thumb" src="${Utils.videoImage(video.id, 'mqdefault')}" alt="" />
        <div class="ytkn-add-heading">
          <h2 class="ytkn-add-title">${Utils.safeText(video.title)}</h2>
          ${meta ? `<span class="ytkn-add-meta">${meta}</span>` : ''}
          ${requester ? `<span class="ytkn-add-requester">
            <img src="${Utils.safeText(requester.picture)}" alt="" referrerpolicy="no-referrer" />
            <span>${Utils.safeText(requester.name ? t('queueRequestBy', requester.name) : t('queueRequest'))}</span>
          </span>` : ''}
        </div>
      </header>

      <section class="ytkn-add-section">
        <h3 class="ytkn-add-label">${t('addWhosSinging')}</h3>
        <div class="ytkn-add-singers"></div>
        <input class="ytkn-add-input" name="new-singer" placeholder="${t('addSomeoneElse')}" autocomplete="off" />
      </section>

      ${compact ? `<details class="ytkn-add-more" ${item ? 'open' : ''}><summary>${Icon('chevron')} ${t('addMore')}</summary>` : ''}
      <section class="ytkn-add-settings">
        <div class="ytkn-add-setting">
          ${InfoButton(t('speedInfo'))}
          <span class="ytkn-add-label">${t('speed')}</span>
          <div class="ytkn-add-stepper">
            <button type="button" ytkn-action="slower" title="${t('slower')}">${Icon('remove')}</button>
            <output ytkn-speed></output>
            <button type="button" ytkn-action="faster" title="${t('faster')}">${Icon('add')}</button>
          </div>
        </div>
        <div class="ytkn-add-setting">
          ${InfoButton(t('keyInfo'))}
          <span class="ytkn-add-label">${t('key')}</span>
          <div class="ytkn-add-stepper">
            <button type="button" ytkn-action="key-down" title="${t('lowerKey')}">${Icon('remove')}</button>
            <output ytkn-key></output>
            <button type="button" ytkn-action="key-up" title="${t('higherKey')}">${Icon('add')}</button>
          </div>
        </div>
        <div class="ytkn-add-setting">
          ${InfoButton(t('lyricsTitle'))}
          <span class="ytkn-add-label">${t('lyrics')}</span>
          <div class="ytkn-add-stepper">
            <button type="button" ytkn-action="lyrics-earlier" title="${t('lyricsEarlier')}">${Icon('remove')}</button>
            <output ytkn-lyrics></output>
            <button type="button" ytkn-action="lyrics-later" title="${t('lyricsLater')}">${Icon('add')}</button>
          </div>
        </div>
      </section>
      ${compact ? '</details>' : ''}

      <footer class="ytkn-add-actions">
        ${compact ? '' : `<a class="ytkn-add-btn ytkn-add-btn-quiet" href="${Utils.safeText(video.url)}" target="_blank" rel="noopener" title="${t('addPreviewTitle')}">
          ${Icon('play')} ${t('addPreview')}
        </a>`}
        <span class="ytkn-add-spacer"></span>
        <button type="button" class="ytkn-add-btn" ytkn-action="dismiss">${t('cancel')}</button>
        <button type="submit" class="ytkn-add-btn ytkn-add-btn-primary">${Utils.safeText(submitLabel)}</button>
      </footer>
    </form>
  `, 'ytkn-add-modal')
  modalElement.classList.add('ytkn-themed')
  if (compact) modalElement.classList.add('ytkn-add-drawer')
  modalElement.setAttribute('ytkn-theme', Theme.resolve(state))

  const singersElement = modalElement.querySelector('.ytkn-add-singers')
  const input = /** @type {HTMLInputElement} */ (modalElement.querySelector('.ytkn-add-input'))
  const isPicked = name => picked.some(other => other.toLowerCase() === name.toLowerCase())

  const renderSingers = () => {
    singersElement.innerHTML = names.map((name, i) => `
      <button type="button" class="ytkn-add-singer" ytkn-index="${i}" aria-pressed="${isPicked(name)}">
        <img src="${Singers.avatarURL(name, avatars, roster)}" alt="" />
        <span>${Utils.safeText(Singers.label(name))}</span>
      </button>
    `).join('')
  }

  const renderSettings = () => {
    modalElement.querySelector('[ytkn-speed]').textContent = Utils.speedString(speed)
    modalElement.querySelector('[ytkn-key]').textContent = Utils.keyString(pitch)
    modalElement.querySelector('[ytkn-action=slower]').disabled = speed <= Config.MIN_SPEED
    modalElement.querySelector('[ytkn-action=faster]').disabled = speed >= Config.MAX_SPEED
    modalElement.querySelector('[ytkn-action=key-down]').disabled = pitch <= -MAX_PITCH
    modalElement.querySelector('[ytkn-action=key-up]').disabled = pitch >= MAX_PITCH
    modalElement.querySelector('[ytkn-lyrics]').textContent = Utils.lyricsString(lyrics)
    modalElement.querySelector('[ytkn-action=lyrics-earlier]').disabled = lyrics <= -MAX_LYRICS
    modalElement.querySelector('[ytkn-action=lyrics-later]').disabled = lyrics >= MAX_LYRICS
  }

  /**
   * @param {string} name
   */
  const toggle = name => {
    if (isPicked(name)) {
      picked = picked.filter(other => other.toLowerCase() !== name.toLowerCase())
    } else if (Singers.isEveryone(name)) {
      picked = [name]
    } else {
      picked = [...picked.filter(other => !Singers.isEveryone(other)), name]
    }
    renderSingers()
  }

  /**
   * Adds whoever's typed in, picked
   * @returns {boolean} Whether there was anyone
   */
  const addTyped = () => {
    const name = Singers.normalise(input.value)
    input.value = ''
    if (!name) return false
    // Everyone, typed in the reader's language, is the Everyone that's there already
    const known = names.find(other => other.toLowerCase() === name.toLowerCase() || (Singers.isEveryone(name) && Singers.isEveryone(other)))
    if (!known) names.push(name)
    if (!isPicked(known ?? name)) toggle(known ?? name)
    return true
  }

  singersElement.addEventListener('click', event => {
    const button = event.target.closest('[ytkn-index]')
    if (button) toggle(names[Number(button.getAttribute('ytkn-index'))])
  })

  input.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return
    // Enter adds the name; with nothing typed, it adds the song
    if (addTyped()) event.preventDefault()
  })

  const step = (action, change) => modalElement.querySelector(`[ytkn-action=${action}]`).addEventListener('click', () => {
    change()
    renderSettings()
  })
  step('slower', () => speed = Math.max(Config.MIN_SPEED, Math.round((speed - SPEED_STEP) * 100) / 100))
  step('faster', () => speed = Math.min(Config.MAX_SPEED, Math.round((speed + SPEED_STEP) * 100) / 100))
  step('key-down', () => pitch = Math.max(-MAX_PITCH, pitch - 1))
  step('key-up', () => pitch = Math.min(MAX_PITCH, pitch + 1))
  step('lyrics-earlier', () => lyrics = clampLyrics(lyrics - LYRICS_STEP))
  step('lyrics-later', () => lyrics = clampLyrics(lyrics + LYRICS_STEP))

  // (YouTube's content security policy blocks inline handlers like onsubmit)
  modalElement.querySelector('form').addEventListener('submit', event => {
    event.preventDefault()
    addTyped()
    const name = picked.join(Config.SINGER_LIST_SPLIT)
    success?.({ name, speed, pitch, lyrics, video, active: false })
    LyricsMemory.set(video.id, lyrics)
    modalElement.remove()
  })
  modalElement.querySelector('[ytkn-action=dismiss]').addEventListener('click', () => modalElement.remove())

  renderSingers()
  renderSettings()
  // Editing: its singers are picked already, so don't open the keyboard
  if (item) modalElement.querySelector('[type=submit]').focus()
  else input.focus()
  return modalElement
}
