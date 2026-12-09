/**
 * Talks to the Chrome Web Store API (v2) for the Karaoke Night listing:
 *
 *   node tools/store.mjs status    the listing's upload and review status
 *   node tools/store.mjs upload    uploads dist/karaoke-night-<version>.zip
 *   node tools/store.mjs publish   submits the uploaded version for review
 *
 * It signs in as the Google Cloud service account that's added to the store
 * publisher, which needs:
 *
 * - CWS_SERVICE_ACCOUNT_KEY: the service account's JSON key (its contents),
 *   or CWS_SERVICE_ACCOUNT_KEY_FILE: the path to it. Without either, it reads
 *   ~/.config/karaoke-night/karaoke-night-publish.json. Keep the key out of
 *   the project folder, so it can't be committed.
 * - CWS_PUBLISHER_ID: the publisher ID, from the dashboard's Settings page
 *
 * The Store workflow (.github/workflows/store.yml) runs it with those as
 * GitHub secrets. Only Node's own modules are used, so nothing to install.
 */
import { createSign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

const ITEM_ID = 'aldjnjfppicbnnoekcadknceoafeaaik'
const SCOPE = 'https://www.googleapis.com/auth/chromewebstore'
const API = 'https://chromewebstore.googleapis.com'

/** @type {string | undefined} The service account's access token, once signed in */
let token

const root = new URL('..', import.meta.url)
const version = JSON.parse(readFileSync(new URL('extension/manifest.json', root), 'utf8')).version
const publisherId = requireEnv('CWS_PUBLISHER_ID')
const itemPath = `publishers/${publisherId}/items/${ITEM_ID}`

const commands = { status, upload, publish }
const command = commands[process.argv[2]]
if (!command) fail(`Usage: node tools/store.mjs <${Object.keys(commands).join('|')}>`)
await command()

async function status() {
  print(await api('GET', `/v2/${itemPath}:fetchStatus`))
}

async function upload() {
  const zip = readFileSync(new URL(`dist/karaoke-night-${version}.zip`, root))
  console.log(`Uploading version ${version} (${Math.round(zip.length / 1024)} KB)`)
  let result = await api('POST', `/upload/v2/${itemPath}:upload`, zip, 'application/zip')
  print(result)
  // Big uploads are processed after the request returns: wait for them
  for (let tries = 0; result.uploadState === 'IN_PROGRESS' && tries < 30; tries++) {
    await new Promise(resolve => setTimeout(resolve, 5000))
    result = await api('GET', `/v2/${itemPath}:fetchStatus`)
    result.uploadState = result.lastAsyncUploadState ?? result.uploadState
    console.log(`Still processing: ${result.uploadState}`)
  }
  if (result.uploadState !== 'SUCCEEDED') fail(`The upload didn't succeed: ${result.uploadState}`)
}

async function publish() {
  print(await api('POST', `/v2/${itemPath}:publish`, JSON.stringify({}), 'application/json'))
  console.log(`Version ${version} is submitted for review. It goes live once Google approves it.`)
}

/** Calls the API as the service account, failing on any error */
async function api(method, path, body, contentType) {
  const response = await fetch(API + path, {
    method,
    body,
    headers: {
      Authorization: `Bearer ${await accessToken()}`,
      ...(contentType && { 'Content-Type': contentType }),
    },
  })
  const text = await response.text()
  if (!response.ok) fail(`${method} ${path} failed (${response.status}): ${text}`)
  return text ? JSON.parse(text) : {}
}

/** An access token for the service account, from a JWT signed with its key */
async function accessToken() {
  if (token) return token
  const keyFile = process.env.CWS_SERVICE_ACCOUNT_KEY_FILE
    || join(homedir(), '.config/karaoke-night/karaoke-night-publish.json')
  const key = JSON.parse(process.env.CWS_SERVICE_ACCOUNT_KEY || readFileSync(keyFile, 'utf8'))
  const now = Math.floor(Date.now() / 1000)
  const base64url = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${base64url({ alg: 'RS256', typ: 'JWT' })}.${base64url({
    iss: key.client_email, scope: SCOPE, aud: key.token_uri, iat: now, exp: now + 3600,
  })}`
  const signature = createSign('RSA-SHA256').update(unsigned).sign(key.private_key, 'base64url')
  const response = await fetch(key.token_uri, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    }),
  })
  const result = await response.json()
  if (!response.ok) fail(`Couldn't sign in as ${key.client_email}: ${JSON.stringify(result)}`)
  return token = result.access_token
}

function requireEnv(name) {
  return process.env[name] || fail(`${name} isn't set: see the top of tools/store.mjs`)
}

function print(result) {
  console.log(JSON.stringify(result, null, 2))
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
