/**
 * Checks each language's extension/_locales/<language>/messages.json against the
 * English one (the default_locale), so a translation can't go out with a
 * message missing or broken. The build runs it first.
 *
 *   node tools/check-locales.mjs
 *   node tools/check-locales.mjs --allow-missing
 *
 * Translations are done all at once, before a release, not as each message
 * is added: until then, a message missing from a language shows in English
 * (see i18n.mjs). --allow-missing, for the checks on every commit, lists the
 * missing ones still to translate without failing; anything else wrong still
 * fails. Packaging a release (tools/package.sh) runs it without, so nothing
 * goes out untranslated.
 *
 * Each language needs:
 * - every English message (or Chrome quietly shows the English)
 * - for messages that depend on a number (songCount_one, songCount_other…),
 *   one for each of the language's plural forms, e.g. _one, _few, _many and
 *   _other in Polish (see Intl.PluralRules)
 * - for the voice's numbered lines (voiceNamed1, voiceNamed2…), at least one,
 *   numbered without gaps. A language can have more or fewer than English.
 * - the same $PLACEHOLDERS$ as English, each defined with the same content,
 *   and the same HTML tags
 * - "locale" set to its own code
 *
 * A regional kind of a language that has its own folder (en_US, with en)
 * only needs the messages that differ, and its own "locale": Chrome looks in
 * en_US first, then en, then the default_locale. Each of its messages is
 * checked like any other.
 *
 * Languages Chrome doesn't support for extensions (Welsh) are in
 * extension/locales/ instead, and are checked the same way. They can only be
 * picked from the popup's language menu, which lists the languages in
 * scripts/languages.mjs: that list must match the folders.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { EXTRA_LANGUAGES, LANGUAGES } from '../extension/scripts/languages.mjs'

const root = new URL('../extension/_locales/', import.meta.url)
const extraRoot = new URL('../extension/locales/', import.meta.url)
const folders = folder => existsSync(folder) ? readdirSync(folder).filter(name => !name.startsWith('.')).sort() : []
const supported = folders(root)
const extra = folders(extraRoot)
const read = language => JSON.parse(readFileSync(new URL(`${language}/messages.json`, extra.includes(language) ? extraRoot : root), 'utf8'))

const english = read('en')
const LIST = /^(voice[A-Z]\w*?)(\d+)$/
const PLURAL = /^(\w+)_(zero|one|two|few|many|other)$/
const LIMITS = { extName: 75, extDescription: 132 }

/** The kinds of message in English: plain, plural (by base name) and list (by base name) */
const plain = Object.keys(english).filter(key => !LIST.test(key) && !PLURAL.test(key))
const plurals = [...new Set(Object.keys(english).map(key => key.match(PLURAL)?.[1]).filter(Boolean))]
const lists = [...new Set(Object.keys(english).map(key => key.match(LIST)?.[1]).filter(Boolean))]

/** What a message of each English key should look like, for checking its translations */
function englishFor(key) {
  const list = key.match(LIST)
  if (list) return english[`${list[1]}1`]
  const plural = key.match(PLURAL)
  if (plural) return english[`${plural[1]}_other`]
  return english[key]
}

const allowMissing = process.argv.includes('--allow-missing')
let problems = 0
/** Messages still to translate, when they're allowed (--allow-missing) */
let untranslated = 0
const languages = [...supported, ...extra].sort()

// The popup's language menu: every language but the default, in the right folder
const menuErrors = []
for (const language of languages) {
  if (language !== 'en' && !LANGUAGES.includes(language)) menuErrors.push(`${language} isn't in LANGUAGES`)
}
for (const language of LANGUAGES) if (!languages.includes(language)) menuErrors.push(`${language} is in LANGUAGES but has no folder`)
for (const language of extra) {
  if (!EXTRA_LANGUAGES.includes(language)) menuErrors.push(`${language} is in locales/ but not EXTRA_LANGUAGES`)
  if (supported.includes(language)) menuErrors.push(`${language} is in both _locales/ and locales/`)
}
for (const language of EXTRA_LANGUAGES) if (!extra.includes(language)) menuErrors.push(`${language} is in EXTRA_LANGUAGES but not locales/`)
if (menuErrors.length) {
  problems += menuErrors.length
  console.log('✗ scripts/languages.mjs')
  menuErrors.forEach(error => console.log(`    ${error}`))
}

for (const language of languages) {
  const errors = []
  /** @type {string[]} Messages it doesn't have yet */
  const missing = []
  let messages
  try {
    messages = read(language)
  } catch (error) {
    console.log(`✗ ${language}: can't read messages.json: ${error.message}`)
    problems++
    continue
  }
  const has = key => typeof messages[key]?.message === 'string' && messages[key].message.trim() !== ''

  if (messages.locale?.message !== language) errors.push(`"locale" should be "${language}", not "${messages.locale?.message}"`)

  // A regional kind (en_US) of a language with its own folder (en): just what differs
  const parent = language.includes('_') && languages.includes(language.split('_')[0]) ? read(language.split('_')[0]) : null
  if (parent) {
    for (const key of Object.keys(messages)) if (!(key in parent)) errors.push(`${key} isn't in ${language.split('_')[0]}`)
  }

  if (!parent) for (const key of plain) if (!has(key)) missing.push(key)

  // Chrome's language codes (pt_BR) as Intl's (pt-BR)
  const categories = new Intl.PluralRules(language.replace('_', '-')).resolvedOptions().pluralCategories
  if (!parent) for (const base of plurals) {
    for (const category of categories) if (!has(`${base}_${category}`)) missing.push(`${base}_${category}`)
  }

  if (!parent) for (const base of lists) {
    if (!has(`${base}1`)) missing.push(`${base}1 (at least one line)`)
    const numbers = Object.keys(messages).map(key => key.match(LIST)).filter(match => match?.[1] === base).map(match => Number(match[2])).sort((a, b) => a - b)
    numbers.forEach((number, i) => {
      if (number !== i + 1) errors.push(`${base} lines should be numbered 1, 2, 3… without gaps (found ${base}${number})`)
    })
  }

  for (const [key, entry] of Object.entries(messages)) {
    const original = englishFor(key)
    if (!original) {
      // Plural forms English doesn't have are fine if the language has them
      const plural = key.match(PLURAL)
      if (!(plural && plurals.includes(plural[1]) && categories.includes(plural[2]))) errors.push(`${key} isn't an English message`)
      continue
    }
    if (typeof entry.message !== 'string') continue

    // Placeholders: the same ones, with the same content
    const used = new Set([...entry.message.matchAll(/\$(\w+)\$/g)].map(match => match[1].toLowerCase()))
    const defined = Object.fromEntries(Object.entries(entry.placeholders ?? {}).map(([name, value]) => [name.toLowerCase(), value.content]))
    const expected = Object.fromEntries(Object.entries(original.placeholders ?? {}).map(([name, value]) => [name.toLowerCase(), value.content]))
    for (const name of used) {
      if (!(name in defined)) errors.push(`${key}: $${name.toUpperCase()}$ isn't in its placeholders`)
      else if (defined[name] !== expected[name]) errors.push(`${key}: placeholder ${name} should be ${expected[name]}, not ${defined[name]}`)
    }
    // Lists and plurals can leave a placeholder out (e.g. "one" in some languages); others can't
    if (!LIST.test(key) && !PLURAL.test(key)) {
      for (const name of Object.keys(expected)) if (!used.has(name)) errors.push(`${key}: $${name.toUpperCase()}$ is missing`)
    }
    if (LIST.test(key)) {
      const englishUses = new Set([...original.message.matchAll(/\$(\w+)\$/g)].map(match => match[1].toLowerCase()))
      for (const name of englishUses) if (!used.has(name)) errors.push(`${key}: $${name.toUpperCase()}$ is missing`)
    }
    // A $ on its own must be written $$ in messages.json
    if (/\$(?!\w+\$|\$|\d)/.test(entry.message.replace(/\$\w+\$/g, ''))) errors.push(`${key}: a lone $ (write $$)`)

    // The same HTML tags
    const tags = message => [...message.matchAll(/<\/?([a-z][a-z0-9]*)/gi)].map(match => match[0]).sort().join(' ')
    if (tags(entry.message) !== tags(original.message)) errors.push(`${key}: HTML tags differ from English (${tags(original.message) || 'none'})`)

    if (LIMITS[key] && entry.message.length > LIMITS[key]) errors.push(`${key} is ${entry.message.length} characters (${LIMITS[key]} at most)`)
  }

  const count = Object.keys(messages).length
  if (allowMissing) untranslated += missing.length
  else errors.unshift(...missing.map(key => `missing ${key}`))
  if (errors.length) {
    problems += errors.length
    console.log(`✗ ${language} (${count} messages)`)
    errors.forEach(error => console.log(`    ${error}`))
  } else if (allowMissing && missing.length) {
    console.log(`… ${language} (${count} messages, ${missing.length} to translate: ${missing.join(', ')})`)
  } else {
    console.log(`✓ ${language} (${count} messages)`)
  }
}

if (untranslated) console.log(`\n${untranslated} message${untranslated === 1 ? '' : 's'} to translate before the next release`)

if (problems) {
  console.log(`\n${problems} problem${problems === 1 ? '' : 's'}`)
  process.exit(1)
}
