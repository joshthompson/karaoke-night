import { defineConfig } from '@playwright/test'

const CI = !!process.env.CI

/**
 * Checks the extension against live YouTube. See README.md.
 *
 * YTKN_REPEAT=3   runs every check three times, each as a new visitor, to
 *                 try more of the experiments YouTube is running
 * HEADED=1        shows the browser
 * YTKN_COOKIES=…  also checks YouTube signed in, with a test account's
 *                 cookies (see support/save-cookies.mjs). From your own
 *                 computer only: never set it on GitHub.
 */
export default defineConfig({
  testDir: './youtube',
  outputDir: './reports/results',
  // Live YouTube is slow, and the karaoke night check plays songs
  timeout: 3 * 60 * 1000,
  expect: { timeout: 15000 },
  fullyParallel: true,
  // Each test starts its own browser; more at once and YouTube gets suspicious
  workers: 2,
  // Once more, as a new visitor: one that passes then is reported as
  // intermittent (often an A/B test), not hidden
  retries: CI ? 1 : 0,
  repeatEach: Number(process.env.YTKN_REPEAT) || 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: './reports/html', open: 'never' }],
    ['./support/summary-reporter.mjs', { outputFolder: './reports' }],
  ],
  use: {
    headless: !process.env.HEADED,
    trace: 'retain-on-failure',
    actionTimeout: 15000,
  },
  projects: [
    {
      name: 'en-US',
      use: { youtubeLocale: { hl: 'en', gl: 'US', browser: 'en-US' } },
    },
    {
      // Another language and country: YouTube's text and its experiments
      // differ, and some of the extension's reading of pages relies on text
      name: 'de-DE',
      use: { youtubeLocale: { hl: 'de', gl: 'DE', browser: 'de-DE' } },
      // The whole night once is enough; the reading of pages is what varies
      testIgnore: /(karaoke-night|one-screen)\.spec/,
    },
    // Signed in, with Premium: how most nights are run. No adverts, a home
    // feed, and other experiments. Only with YTKN_COOKIES (see README.md).
    ...(process.env.YTKN_COOKIES ? [{
      name: 'signed-in',
      use: { youtubeLocale: { hl: 'en', gl: 'US', browser: 'en-US' }, signedIn: true },
      // What signing in changes: YouTube's pages, and the night
      testMatch: /(pages|karaoke-night|kiosk-layout)\.spec/,
    }] : []),
  ],
})
