// Generates build-config.json, which is bundled into the packaged app.
// Set LHS_DESKTOP_WEB_URL when packaging to override the built-in official Web origin.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const raw = (process.env.LHS_DESKTOP_WEB_URL ?? '').trim()

let webUrl = null
if (raw !== '') {
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    console.error(`[desktop] LHS_DESKTOP_WEB_URL is not a valid URL: ${raw}`)
    process.exit(1)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    console.error(`[desktop] LHS_DESKTOP_WEB_URL must use http:// or https://: ${raw}`)
    process.exit(1)
  }
  if (parsed.username !== '' || parsed.password !== '') {
    console.error('[desktop] LHS_DESKTOP_WEB_URL must not contain credentials')
    process.exit(1)
  }
  webUrl = parsed.origin
}

const target = path.join(root, 'build-config.json')
fs.writeFileSync(target, `${JSON.stringify({ webUrl }, null, 2)}\n`, 'utf8')
console.log(
  webUrl === null
    ? '[desktop] build-config.json: no Web URL configured (development uses http://127.0.0.1:5173; packaged builds use the built-in official server)'
    : `[desktop] build-config.json: Web URL set to ${webUrl}`,
)
