/**
 * Checks each language's _locales/<language>/messages.json against the
 * English one (the default_locale), so a translation can't go out with a
 * message missing or broken. The build runs it first.
 *
 *   node tools/check-locales.mjs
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
 */

import { readdirSync, readFileSync } from 'node:fs'

const root = new URL('../_locales/', import.meta.url)
const read = language => JSON.parse(readFileSync(new URL(`${language}/messages.json`, root), 'utf8'))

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

let problems = 0
const languages = readdirSync(root).filter(name => !name.startsWith('.')).sort()

for (const language of languages) {
  const errors = []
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

  if (!parent) for (const key of plain) if (!has(key)) errors.push(`missing ${key}`)

  // Chrome's language codes (pt_BR) as Intl's (pt-BR)
  const categories = new Intl.PluralRules(language.replace('_', '-')).resolvedOptions().pluralCategories
  if (!parent) for (const base of plurals) {
    for (const category of categories) if (!has(`${base}_${category}`)) errors.push(`missing ${base}_${category}`)
  }

  if (!parent) for (const base of lists) {
    if (!has(`${base}1`)) errors.push(`missing ${base}1 (at least one line)`)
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
  if (errors.length) {
    problems += errors.length
    console.log(`✗ ${language} (${count} messages)`)
    errors.forEach(error => console.log(`    ${error}`))
  } else {
    console.log(`✓ ${language} (${count} messages)`)
  }
}

if (problems) {
  console.log(`\n${problems} problem${problems === 1 ? '' : 's'}`)
  process.exit(1)
}
