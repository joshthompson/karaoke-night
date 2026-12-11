/**
 * Writes reports/summary.md and reports/summary.json: what broke, in words,
 * for a person (the scheduled run puts summary.md in a GitHub issue).
 *
 * It tells apart:
 * - broken: a check failed every time it ran (YouTube changed something
 *   for everyone, or for everyone in this language)
 * - intermittent: it failed some times and passed others, as different
 *   new visitors. Usually YouTube trying a change out on some visitors (an
 *   A/B test or a gradual rollout): soon it may be everyone
 * - blocked: YouTube wouldn't serve the page (a robot check or consent
 *   page), so it couldn't be checked. Not a failure, but not a pass
 *
 * And, whatever happened, what the extension itself noticed of YouTube
 * changing (youtube-change annotations, see fixtures.mjs): something found
 * only by a fallback is a warning before it breaks. Parts of a check that
 * couldn't be done (partly-blocked) are listed too.
 *
 * @implements {import('@playwright/test/reporter').Reporter}
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export default class SummaryReporter {
  constructor({ outputFolder = 'reports' } = {}) {
    this.outputFolder = outputFolder
    /** @type {Map<string, any>} */
    this.checks = new Map()
  }

  onBegin(config) {
    this.startedAt = new Date()
    this.rootDir = config.rootDir
  }

  /**
   * @param {import('@playwright/test/reporter').TestCase} test
   * @param {import('@playwright/test/reporter').TestResult} result
   */
  onTestEnd(test, result) {
    const [, project, , ...titles] = test.titlePath()
    const key = `${project} › ${titles.join(' › ')}`
    const check = this.checks.get(key) ?? {
      project,
      // From its describe(), or else from its title: "Feature: what it checks"
      feature: titles.length > 1 ? titles[0] : titles[0].split(': ')[0],
      title: titles.length > 1 ? titles.at(-1) : titles[0].split(': ').slice(1).join(': ') || titles[0],
      file: test.location.file.replace(`${this.rootDir}/`, ''),
      runs: 0, passed: 0, failed: 0, blocked: 0,
      errors: [], youtube: [], blockedReasons: [], adverts: 0, changes: [], partlyBlocked: [], newLayouts: [],
    }
    this.checks.set(key, check)
    check.runs++

    // (Annotations added while a test runs can show up in both lists)
    const annotations = [...new Map([...test.annotations, ...result.annotations]
      .map(annotation => [`${annotation.type}|${annotation.description}`, annotation])).values()]
    const blocked = annotations.filter(annotation => annotation.type === 'blocked')
    if (result.status === 'skipped' && blocked.length) {
      check.blocked++
      check.blockedReasons.push(...blocked.map(annotation => annotation.description))
    } else if (result.status === 'skipped') {
      check.runs--
    } else if (result.status === test.expectedStatus) {
      check.passed++
    } else {
      check.failed++
      const error = result.errors[0]
      const message = stripAnsi(error?.message ?? result.status).split('\n').filter(Boolean).slice(0, 4).join('\n')
      check.errors.push(message)
    }
    for (const annotation of annotations) {
      if (annotation.type === 'youtube') check.youtube.push(`${result.status === test.expectedStatus ? 'passed' : result.status === 'skipped' ? 'blocked' : 'FAILED'}: ${annotation.description}`)
      if (annotation.type === 'advert') check.adverts++
      if (annotation.type === 'youtube-change') check.changes.push(annotation.description)
      if (annotation.type === 'partly-blocked') check.partlyBlocked.push(annotation.description)
      if (annotation.type === 'new-layout') check.newLayouts.push(annotation.description)
    }
  }

  onEnd() {
    const checks = [...this.checks.values()].filter(check => check.runs > 0)
    for (const check of checks) {
      check.status = check.failed && !check.passed ? 'broken'
        : check.failed ? 'intermittent'
        : check.passed ? 'passed'
        : 'blocked'
    }
    const count = status => checks.filter(check => check.status === status).length
    const verdict = count('broken') ? 'broken'
      : count('intermittent') ? 'intermittent'
      : count('blocked') && !count('passed') ? 'blocked'
      : count('blocked') ? 'passed-some-blocked'
      : 'passed'

    const summary = {
      verdict,
      startedAt: this.startedAt.toISOString(),
      counts: { broken: count('broken'), intermittent: count('intermittent'), blocked: count('blocked'), passed: count('passed') },
      checks,
    }
    mkdirSync(this.outputFolder, { recursive: true })
    writeFileSync(join(this.outputFolder, 'summary.json'), JSON.stringify(summary, null, 2))
    writeFileSync(join(this.outputFolder, 'summary.md'), markdown(summary))
    console.log(`\n${HEADLINES[verdict]}  (reports/summary.md)`)
  }

  printsToStdio() {
    return false
  }
}

const HEADLINES = {
  'broken': '❌ Something YouTube changed has broken Karaoke Night',
  'intermittent': '⚠️ Something fails for some visitors: YouTube is probably trying out a change',
  'blocked': '⛔ YouTube blocked every check, so nothing could be checked',
  'passed-some-blocked': '✅ Everything that could be checked works (YouTube blocked some checks)',
  'passed': '✅ Everything works on YouTube today',
}

function markdown(summary) {
  const { checks, counts } = summary
  const lines = [`## ${HEADLINES[summary.verdict]}`, '']
  lines.push(`${counts.passed} passed · ${counts.broken} broken · ${counts.intermittent} intermittent · ${counts.blocked} couldn't be checked  `)
  lines.push(`Run started ${summary.startedAt}`, '')

  const section = (status, heading, intro) => {
    const found = checks.filter(check => check.status === status)
    if (!found.length) return
    lines.push(`### ${heading}`, '', intro, '')
    for (const check of found) {
      lines.push(`#### ${check.feature}: ${check.title} (${check.project})`, '')
      lines.push(`Failed ${check.failed} of ${check.runs} runs${check.blocked ? ` (and ${check.blocked} blocked)` : ''}. \`${check.file}\``, '')
      const errors = [...new Set(check.errors)]
      if (errors.length) lines.push('```', ...errors.slice(0, 2), '```', '')
      if (check.youtube.length) {
        lines.push('YouTube versions seen:', '', ...[...new Set(check.youtube)].map(line => `- ${line}`), '')
      }
    }
  }
  section('broken', 'Broken', 'These failed every time they ran.')
  section('intermittent', 'Intermittent', 'These failed for some new visitors and passed for others, which usually means YouTube is trying a change out on some people. Compare the experiments of a failing run with a passing one (youtube-experiments.txt in the HTML report) to find it.')

  const blocked = checks.filter(check => check.status === 'blocked')
  if (blocked.length) {
    lines.push('### Couldn\'t be checked', '', 'YouTube wouldn\'t serve these pages to this computer. That\'s about where the check ran from, not the extension.', '')
    for (const check of blocked) lines.push(`- ${check.feature}: ${check.title} (${check.project}): ${[...new Set(check.blockedReasons)].join(', ')}`)
    lines.push('')
  }

  const changes = checks.filter(check => check.changes.length)
  if (changes.length) {
    lines.push('### Signs YouTube is changing something', '', 'The extension noticed these itself (see youtube-changes.mjs). Something found only by a fallback still works, for now: fix the first way before the fallback stops working too.', '')
    for (const check of changes) lines.push(`- ${check.feature}: ${check.title} (${check.project}): ${[...new Set(check.changes)].join(', ')}`)
    lines.push('')
  }

  const partly = checks.filter(check => check.partlyBlocked.length)
  if (partly.length) {
    lines.push('### Partly checked', '', 'YouTube wouldn\'t serve part of these, so that part was done another way.', '')
    for (const check of partly) lines.push(`- ${check.feature}: ${check.title} (${check.project}): ${[...new Set(check.partlyBlocked)].join(', ')}`)
    lines.push('')
  }

  const layouts = [...new Set(checks.flatMap(check => check.newLayouts))]
  if (layouts.length) {
    lines.push('### New layouts of YouTube\'s data', '', 'Copy these from the run\'s reports into tests/fixtures/, so every commit is checked against them (see tests/README.md).', '')
    for (const layout of layouts) lines.push(`- ${layout}`)
    lines.push('')
  }

  const passed = checks.filter(check => check.status === 'passed')
  if (passed.length) {
    lines.push('<details><summary>Passed</summary>', '')
    for (const check of passed) lines.push(`- ${check.feature}: ${check.title} (${check.project})`)
    lines.push('', '</details>', '')
  }
  return lines.join('\n')
}

function stripAnsi(text) {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;]*m/g, '')
}
