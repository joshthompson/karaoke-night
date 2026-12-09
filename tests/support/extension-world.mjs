/**
 * Runs code inside the extension's content script world on a YouTube page,
 * so a test can call the extension's own modules (Search, VideoCards,
 * Player…) exactly as the extension does, rather than only poking its UI.
 * When YouTube changes something, the failing check then names the
 * function that broke.
 *
 * Content scripts run in an "isolated world": same DOM as the page, but
 * their own globals (chrome.*, the extension's modules). Playwright only
 * evaluates in the page's own world, so this goes through the DevTools
 * protocol and asks for the extension's world by its origin.
 */
export class ExtensionWorld {
  /**
   * @param {import('@playwright/test').Page} page
   * @param {string} extensionId
   */
  static async attach(page, extensionId) {
    const cdp = await page.context().newCDPSession(page)
    const world = new ExtensionWorld(cdp, `chrome-extension://${extensionId}`)
    cdp.on('Runtime.executionContextCreated', ({ context }) => {
      if (context.origin === world.origin) world.contexts.set(context.id, context)
    })
    cdp.on('Runtime.executionContextDestroyed', ({ executionContextId }) => world.contexts.delete(executionContextId))
    cdp.on('Runtime.executionContextsCleared', () => world.contexts.clear())
    // Enabling reports the contexts that already exist too
    await cdp.send('Runtime.enable')
    return world
  }

  /**
   * @param {import('@playwright/test').CDPSession} cdp
   * @param {string} origin
   */
  constructor(cdp, origin) {
    this.cdp = cdp
    this.origin = origin
    /** @type {Map<number, any>} */
    this.contexts = new Map()
  }

  /**
   * The extension's world in the page's main frame (not in YouTube's iframes)
   * @param {number} timeout ms
   * @returns {Promise<number>} Its context id
   */
  async contextId(timeout = 15000) {
    const until = Date.now() + timeout
    for (;;) {
      const { frameTree } = await this.cdp.send('Page.getFrameTree')
      const mainFrame = frameTree.frame.id
      const found = [...this.contexts.values()].filter(context => context.auxData?.frameId === mainFrame).at(-1)
      if (found) return found.id
      if (Date.now() > until) throw new Error('The extension isn\'t running on this page: its content script never started')
      await new Promise(resolve => setTimeout(resolve, 100))
    }
  }

  /**
   * Runs a function in the extension's world and returns what it returns
   * (which must survive JSON). The function gets `mod`, which imports one of
   * the extension's modules by its path in scripts/, then the args.
   *
   *   await world.run(async (mod, query) => {
   *     const { Search } = await mod('search.mjs')
   *     return Search.page(query)
   *   }, 'bohemian rhapsody')
   *
   * @template T
   * @param {(mod: (path: string) => Promise<any>, ...args: any[]) => T | Promise<T>} fn
   * @param {...any} args
   * @returns {Promise<T>}
   */
  async run(fn, ...args) {
    const expression = `(${fn.toString()})(path => import(chrome.runtime.getURL('scripts/' + path)), ...${JSON.stringify(args)})`
    // The page may navigate between finding the world and using it: once more if so
    for (let attempt = 0; ; attempt++) {
      const contextId = await this.contextId()
      try {
        const { result, exceptionDetails } = await this.cdp.send('Runtime.evaluate', {
          expression,
          contextId,
          awaitPromise: true,
          returnByValue: true,
          userGesture: true,
        })
        if (exceptionDetails) {
          const message = exceptionDetails.exception?.description ?? exceptionDetails.text
          throw new ExtensionError(message)
        }
        return result.value
      } catch (error) {
        if (error instanceof ExtensionError || attempt > 0) throw error
        if (!/context|Execution context was destroyed|Cannot find context/i.test(String(error?.message))) throw error
        this.contexts.delete(contextId)
      }
    }
  }

  /**
   * Waits until a function run in the extension's world returns something truthy
   * @template T
   * @param {(mod: (path: string) => Promise<any>, ...args: any[]) => T | Promise<T>} fn
   * @param {{ timeout?: number, interval?: number, message?: string, args?: any[] }=} options
   * @returns {Promise<T>}
   */
  async waitFor(fn, { timeout = 15000, interval = 250, message, args = [] } = {}) {
    const until = Date.now() + timeout
    let last
    for (;;) {
      try {
        last = await this.run(fn, ...args)
        if (last) return last
      } catch (error) {
        last = error
      }
      if (Date.now() > until) {
        const detail = last instanceof Error ? last.message : JSON.stringify(last)
        throw new Error(`${message ?? 'Timed out waiting in the extension'} (last: ${detail})`)
      }
      await new Promise(resolve => setTimeout(resolve, interval))
    }
  }
}

/** Thrown by the code run in the extension's world itself */
class ExtensionError extends Error {}
