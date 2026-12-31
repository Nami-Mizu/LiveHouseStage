/**
 * Encrypts the licensed background sources for server-side decryption.
 *
 * - Source files come from the local `asset` folder (override with LHS_ASSET_DIR).
 *   The raw images are never copied into the repository.
 * - Ciphertexts and a manifest are written to `content/backgrounds/` and are meant
 *   to be committed. The AES-256-GCM key comes from LHS_ASSET_KEY (or the ignored
 *   repo-root `.env` file) and must never be committed.
 * - Ciphertext layout: MAGIC (8 bytes) || nonce (12) || auth tag (16) || ciphertext.
 *   The scene id is bound as additional authenticated data.
 *
 * Run with `pnpm backgrounds:encrypt`; add `--force` after rotating LHS_ASSET_KEY.
 */

import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.resolve(process.env.LHS_ASSET_DIR ?? path.join(repoRoot, '..', 'asset'))
const outputDir = path.join(repoRoot, 'content', 'backgrounds')
const manifestPath = path.join(outputDir, 'manifest.json')
const envFile = path.join(repoRoot, '.env')

const MAGIC = Buffer.from('LHSBG01\n', 'ascii')
const NONCE_BYTES = 12
const FORCE = process.argv.includes('--force')

/** The source file, stable scene id and browser MIME type for every licensed background. */
const sources = [
  { source: 'room_day.jpg', id: 'modern-day', mime: 'image/jpeg' },
  { source: 'room_night.jpg', id: 'modern-dusk', mime: 'image/jpeg' },
  { source: 'room_midnight.jpg', id: 'modern-midnight', mime: 'image/jpeg' },
  { source: 'room_midnight_light_1.jpg', id: 'modern-midnight-lamp', mime: 'image/jpeg' },
  { source: 'room_midnight_light_2.jpg', id: 'modern-midnight-ceiling', mime: 'image/jpeg' },
  { source: 'livingroom_day.png', id: 'livingroom-day', mime: 'image/png' },
  { source: 'livingroom_night.png', id: 'livingroom-night', mime: 'image/png' },
  { source: 'livingroom_midnight_light.png', id: 'livingroom-midnight-light', mime: 'image/png' },
  { source: 'livingroom_midnight.png', id: 'livingroom-midnight', mime: 'image/png' },
]

function sha256Hex(value) {
  return createHash('sha256').update(value).digest('hex')
}

function isSafeId(value) {
  return /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)
}

function encryptAsset(id, plain, key) {
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv('aes-256-gcm', key, nonce)
  cipher.setAAD(Buffer.from(`lhs-background-v1:${id}`, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([MAGIC, nonce, tag, ciphertext])
}

async function readPreviousManifest() {
  if (!existsSync(manifestPath)) {
    return null
  }
  try {
    return JSON.parse(await readFile(manifestPath, 'utf8'))
  } catch {
    console.warn('[backgrounds] existing manifest is unreadable; encryption will be regenerated')
    return null
  }
}

if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

const keyText = (process.env.LHS_ASSET_KEY ?? '').trim()
if (keyText === '') {
  console.error(
    '[backgrounds] LHS_ASSET_KEY is missing. Add it to the ignored repo-root .env file or the environment.',
  )
  process.exit(1)
}

const key = Buffer.from(keyText, 'base64')
if (key.length !== 32 || key.toString('base64') !== keyText) {
  console.error('[backgrounds] LHS_ASSET_KEY must be standard base64 for exactly 32 bytes')
  process.exit(1)
}

if (!existsSync(sourceDir)) {
  console.error(`[backgrounds] source directory not found: ${sourceDir}`)
  process.exit(1)
}

for (const item of sources) {
  if (!isSafeId(item.id)) {
    console.error(`[backgrounds] invalid scene id: ${item.id}`)
    process.exit(1)
  }
  if (!existsSync(path.join(sourceDir, item.source))) {
    console.error(`[backgrounds] missing source: ${item.source}`)
    process.exit(1)
  }
}

await mkdir(outputDir, { recursive: true })

const previous = await readPreviousManifest()
const fingerprint = sha256Hex(key)
const nextAssets = {}
let encryptedCount = 0
let unchangedCount = 0

for (const item of sources) {
  const plain = await readFile(path.join(sourceDir, item.source))
  const sourceSha256 = sha256Hex(plain)
  const fileName = `${item.id}${path.extname(item.source)}.enc`
  const encryptedPath = path.join(outputDir, fileName)
  const old = previous?.assets?.[item.id]
  const reusable =
    !FORCE &&
    previous?.keyFingerprint === fingerprint &&
    old?.file === fileName &&
    old?.sourceSha256 === sourceSha256 &&
    existsSync(encryptedPath)

  if (reusable) {
    unchangedCount += 1
  } else {
    await writeFile(encryptedPath, encryptAsset(item.id, plain, key))
    encryptedCount += 1
    console.log(
      `[backgrounds] encrypted ${item.source} -> ${path.relative(repoRoot, encryptedPath)}`,
    )
  }

  nextAssets[item.id] = {
    file: fileName,
    mime: item.mime,
    sourceSha256,
    plainBytes: plain.length,
  }
}

const staleEntries = Object.entries(previous?.assets ?? {}).filter(([id]) => !(id in nextAssets))
for (const [id, entry] of staleEntries) {
  if (
    !isSafeId(id) ||
    typeof entry?.file !== 'string' ||
    path.basename(entry.file) !== entry.file
  ) {
    continue
  }
  const stalePath = path.join(outputDir, entry.file)
  if (existsSync(stalePath)) {
    await unlink(stalePath)
    console.log(`[backgrounds] removed stale ${entry.file}`)
  }
}

const sortedAssets = Object.fromEntries(
  Object.entries(nextAssets).sort(([left], [right]) => left.localeCompare(right)),
)
const nextManifest = {
  version: 1,
  algorithm: 'aes-256-gcm',
  keyFingerprint: fingerprint,
  assets: sortedAssets,
}
const nextManifestText = `${JSON.stringify(nextManifest, null, 2)}\n`
const previousManifestText = existsSync(manifestPath) ? await readFile(manifestPath, 'utf8') : null
if (previousManifestText !== nextManifestText) {
  await writeFile(manifestPath, nextManifestText, 'utf8')
}

console.log(
  `[backgrounds] ${encryptedCount} encrypted, ${unchangedCount} unchanged, ${staleEntries.length} stale, target: ${path.relative(repoRoot, outputDir)}`,
)
