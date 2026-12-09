/**
 * For the scheduled run on GitHub (.github/workflows/youtube-check.yml):
 * keeps one GitHub issue, labelled youtube-check, in step with
 * reports/summary.json.
 *
 * - Broken or intermittent: opens the issue, or comments on the open one
 *   when what's failing has changed (not every run, so it isn't noisy)
 * - Passing again: says so and closes it
 * - Blocked (YouTube wouldn't serve GitHub's computers): leaves it be
 *
 * Needs the gh command and GH_TOKEN, as GitHub Actions has.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const LABEL = 'youtube-check'
const summary = JSON.parse(readFileSync(new URL('../reports/summary.json', import.meta.url), 'utf8'))
const markdown = readFileSync(new URL('../reports/summary.md', import.meta.url), 'utf8')
const run = process.env.GITHUB_RUN_ID
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
  : null

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim()

const failing = summary.checks.filter(check => check.status === 'broken' || check.status === 'intermittent')
// What's failing and how, so a comment is only added when that changes
const signature = createHash('sha1')
  .update(failing.map(check => `${check.status}|${check.project}|${check.feature}|${check.title}`).sort().join('\n'))
  .digest('hex').slice(0, 12)
const marker = `<!-- youtube-check:${signature} -->`

const open = JSON.parse(gh('issue', 'list', '--label', LABEL, '--state', 'open', '--json', 'number,body', '--limit', '1'))[0]

const body = [
  markdown,
  run ? `The full report, with screenshots, traces and YouTube's data from each failure, is in the **reports** artifact of [this run](${run}).` : '',
  '',
  'To check a fix: run the "YouTube check" workflow by hand, or `pnpm test:youtube` locally. This issue closes itself when the checks pass again.',
  marker,
].join('\n')
const bodyFile = 'reports/issue-body.md'
writeFileSync(bodyFile, body)

if (failing.length) {
  if (!open) {
    gh('label', 'create', LABEL, '--color', 'd93f0b', '--description', 'The scheduled check against live YouTube', '--force')
    const title = summary.verdict === 'broken'
      ? `YouTube changed something: ${failing.map(check => check.feature).filter((name, i, all) => all.indexOf(name) === i).join(', ')} broken`
      : `YouTube may be trying out a change: ${failing[0].feature} fails for some visitors`
    console.log(gh('issue', 'create', '--title', title, '--label', LABEL, '--body-file', bodyFile))
  } else {
    const comments = gh('issue', 'view', String(open.number), '--json', 'comments', '--jq', '[.comments[].body] | join("\\n")')
    if (`${open.body}\n${comments}`.includes(marker)) {
      console.log(`Issue #${open.number} already describes these failures`)
    } else {
      gh('issue', 'comment', String(open.number), '--body-file', bodyFile)
      console.log(`Commented on issue #${open.number}: what's failing has changed`)
    }
  }
} else if (open && summary.verdict.startsWith('passed')) {
  gh('issue', 'comment', String(open.number), '--body', `✅ Every check passes again${run ? ` ([run](${run}))` : ''}.`)
  gh('issue', 'close', String(open.number))
  console.log(`Closed issue #${open.number}`)
} else {
  console.log(`Nothing to report (${summary.verdict})`)
}
