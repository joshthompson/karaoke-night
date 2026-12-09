/**
 * Loads the main script with an import so that it is loaded as a module and
 * can then use modules itself. The module starts itself when imported.
 */
(async () => {
  try {
    await import(chrome.runtime.getURL('scripts/youtube.mjs'))
  } catch (error) {
    console.log('YTKN Error', error)
  }
})()
