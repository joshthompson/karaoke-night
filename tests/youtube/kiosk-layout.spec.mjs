/**
 * Karaoke Controls keep their layout once the preview is playing. The
 * preview is YouTube's own watch page, loaded in the same tab behind
 * Karaoke Controls (kiosk-preview.mjs), so YouTube's page and its styles
 * share the document with them. Once, in about one run in six, Speed, Key
 * and Lyrics lost their layout there: Faster couldn't be clicked and the ⓘ
 * buttons jumped to the page's corner.
 */
import { test, expect } from '../support/fixtures.mjs'
import { Night, VIDEOS } from '../support/night.mjs'

/** How long to keep checking the layout once the preview is playing */
const WATCH_FOR = 20000

/**
 * What's wrong with the settings' layout, if anything
 * @param {import('@playwright/test').Page} kiosk
 * @returns {Promise<string[]>}
 */
function layoutProblems(kiosk) {
  return kiosk.evaluate(() => {
    const problems = []
    const settings = document.querySelector('.ytkn-kiosk-settings')
    if (!settings) return ['no settings']
    const area = settings.getBoundingClientRect()
    for (const cell of settings.querySelectorAll(':scope > .ytkn-kiosk-setting, :scope > .ytkn-kiosk-setting-group > .ytkn-kiosk-setting')) {
      if (cell.offsetParent === null) continue // Hidden (the voice setting, with the voice off)
      const style = getComputedStyle(cell)
      const rect = cell.getBoundingClientRect()
      const name = cell.textContent.trim().replace(/\s+/g, ' ').slice(0, 30)
      if (cell.querySelector('.ytkn-kiosk-stepper')) {
        // Where they are, not how: the card's a grid now, and was a flex column
        const label = cell.querySelector(':scope > span')?.getBoundingClientRect()
        const stepper = cell.querySelector('.ytkn-kiosk-stepper').getBoundingClientRect()
        if (!label || label.bottom > stepper.top + 1) problems.push(`"${name}" isn't its name over − value + (display: ${style.display})`)
        if (style.position !== 'relative') problems.push(`"${name}" doesn't hold its ⓘ button (position: ${style.position})`)
        const info = cell.querySelector('[ytkn-info]')?.getBoundingClientRect()
        if (info && (info.left < rect.left - 1 || info.right > rect.right + 1 || info.top < rect.top - 1 || info.bottom > rect.bottom + 1)) {
          problems.push(`"${name}"'s ⓘ button is outside it`)
        }
        for (const button of cell.querySelectorAll('.ytkn-kiosk-stepper button')) {
          const box = button.getBoundingClientRect()
          const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          if (!button.contains(top)) problems.push(`"${name}"'s ${button.getAttribute('ytkn-action')} button is covered by ${top?.localName}.${top?.className}`)
        }
      } else if (cell.querySelector('input[type="range"], .ytkn-kiosk-switch')) {
        // A row in a group spans the group's inside: the group's width less its padding
        const group = cell.parentElement.closest('.ytkn-kiosk-setting-group')
        const groupStyle = group && getComputedStyle(group)
        const width = group
          ? group.getBoundingClientRect().width - parseFloat(groupStyle.paddingLeft) - parseFloat(groupStyle.paddingRight)
          : area.width
        const of = group ? "its group's" : "the settings'"
        if (group && Math.abs(group.getBoundingClientRect().width - area.width) > 2) problems.push(`The group around "${name}" isn't the settings' full width (${Math.round(group.getBoundingClientRect().width)} of ${Math.round(area.width)}px)`)
        if (Math.abs(rect.width - width) > 2) problems.push(`"${name}" isn't ${of} full width (${Math.round(rect.width)} of ${Math.round(width)}px)`)
      }
    }
    return problems
  })
}

/**
 * Checks the settings' layout every second for a while
 * @param {import('@playwright/test').Page} kiosk
 * @param {number} duration
 * @param {string} when
 */
async function watchLayout(kiosk, duration, when) {
  const until = Date.now() + duration
  do {
    const problems = await layoutProblems(kiosk)
    if (problems.length) {
      await test.info().attach('karaoke-controls.png', { body: await kiosk.screenshot(), contentType: 'image/png' })
      expect(problems, `Karaoke Controls' settings ${when}`).toEqual([])
    }
    await kiosk.waitForTimeout(1000)
  } while (Date.now() < until)
}

/**
 * Waits for the preview to be playing a video (not an advert)
 * @param {Night} night
 * @param {string} id
 */
async function untilPreviewPlays(night, id) {
  const { kiosk } = night
  const until = Date.now() + 3 * 60 * 1000
  for (;;) {
    const skip = kiosk.locator('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern').first()
    if (await skip.isVisible().catch(() => false)) await skip.click({ timeout: 2000, force: true }).catch(() => {})
    const preview = await kiosk.evaluate(() => {
      const video = document.querySelector('.ytkn-preview-player video')
      return {
        id: document.querySelector('ytd-watch-flexy')?.getAttribute('video-id') ?? null,
        pinned: !!video,
        paused: video?.paused ?? null,
        ad: !!document.querySelector('#movie_player.ad-showing'),
      }
    })
    if (preview.id === id && preview.pinned && !preview.paused && !preview.ad) return
    if (Date.now() > until) {
      // Usually the Player's stuck, and the preview is only following it
      const player = await night.playerNow().catch(error => String(error))
      throw new Error(`The preview never played ${id}. Preview: ${JSON.stringify(preview)}. Player: ${JSON.stringify(player)}`)
    }
    await kiosk.waitForTimeout(500)
  }
}

test('Karaoke Controls keep their layout with the preview playing behind them', async ({ karaoke }) => {
  test.setTimeout(6 * 60 * 1000)
  const night = await Night.start(karaoke)
  const { kiosk } = night
  await watchLayout(kiosk, 0, 'before the preview')

  await night.queueVideo(VIDEOS.long)
  await night.queueVideo(VIDEOS.other)
  await night.openPlayer()

  await test.step('the preview loads the first song', async () => {
    await untilPreviewPlays(night, VIDEOS.long)
    await watchLayout(kiosk, 15000, 'with the preview playing')
  })

  await test.step('pause, play, faster, higher', async () => {
    const play = kiosk.locator('.ytkn-kiosk-controls [ytkn-action=play]')
    await play.click()
    await kiosk.waitForTimeout(2000)
    await play.click()
    await watchLayout(kiosk, 5000, 'after pausing and playing')
    await kiosk.locator('.ytkn-kiosk-settings [ytkn-action=faster]').click()
    await kiosk.locator('.ytkn-kiosk-settings [ytkn-action=key-up]').click()
    await expect.poll(async () => Number((await night.queue())[0]?.speed), { message: 'Faster works' }).toBeGreaterThan(1)
  })

  await test.step('the preview moves to the next song', async () => {
    await kiosk.locator('.ytkn-kiosk-controls [ytkn-action=next]').click()
    await untilPreviewPlays(night, VIDEOS.other)
    await watchLayout(kiosk, 8000, 'after the preview moved to the next song')
  })
})
