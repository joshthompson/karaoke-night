/**
 * Loads the main script with an import so that it is loaded as a module and
 * can then use modules itself. The module starts itself when imported.
 *
 * The extension can reach all of youtube.com, but only runs on YouTube and
 * YouTube Music: not YouTube Studio, the mobile site and so on.
 */
const KARAOKE_HOSTS = ['www.youtube.com', 'music.youtube.com']

if (KARAOKE_HOSTS.includes(window.location.hostname)) {
  (async () => {
    try {
      await import(chrome.runtime.getURL('scripts/youtube.mjs'))
    } catch (error) {
      console.log('YTKN Error', error)
    }
  })()
}
