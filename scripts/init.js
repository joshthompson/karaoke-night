/**
 * Loads the initial script with an import so that it is loaded as a module and
 * can then use modules itself
 */
(async () => {
  const src = chrome.runtime.getURL('scripts/youtube.mjs')
  const contentScript = await import(src)
  try {
    contentScript.main()
  } catch (error) {
    console.log('YTKN Error', error)
  }
})()
