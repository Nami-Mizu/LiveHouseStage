/**
 * Copies the purchased local artwork into the web app's public folder.
 *
 * The original files stay outside the repository (workspace root / asset) and the
 * copies are gitignored: they are used for local preview only, not redistributed.
 */

import { existsSync } from 'node:fs'
import { copyFile, mkdir, stat } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.resolve(process.env.LHS_ASSET_DIR ?? path.join(repoRoot, '..', 'asset'))
const targetDir = path.join(repoRoot, 'apps', 'web', 'public', 'media')

/** source filename -> public filename */
const assets = {
  'room_day.jpg': 'modern-day.jpg',
  'room_night.jpg': 'modern-dusk.jpg',
  'room_midnight.jpg': 'modern-midnight.jpg',
  'room_midnight_light_1.jpg': 'modern-midnight-lamp.jpg',
  'room_midnight_light_2.jpg': 'modern-midnight-ceiling.jpg',
  'livingroom_day.mp4': 'study-day.mp4',
  'livingroom_noon.mp4': 'study-noon.mp4',
  'livingroom_night.mp4': 'study-night.mp4',
}

if (!existsSync(sourceDir)) {
  console.error(`[assets] source folder not found: ${sourceDir}`)
  console.error('[assets] pass LHS_ASSET_DIR=/path/to/asset when the folder lives elsewhere.')
  process.exitCode = 1
} else {
  await mkdir(targetDir, { recursive: true })
  let copied = 0
  let skipped = 0

  for (const [from, to] of Object.entries(assets)) {
    const source = path.join(sourceDir, from)
    const target = path.join(targetDir, to)
    if (!existsSync(source)) {
      console.warn(`[assets] missing: ${from} (skipped ${to})`)
      continue
    }

    const [fromStat, toStat] = await Promise.all([
      stat(source),
      existsSync(target) ? stat(target) : Promise.resolve(null),
    ])
    if (toStat && toStat.size === fromStat.size && toStat.mtimeMs >= fromStat.mtimeMs) {
      skipped += 1
      continue
    }

    await copyFile(source, target)
    copied += 1
    console.log(`[assets] ${from} -> ${to}`)
  }

  console.log(`[assets] copied ${copied}, unchanged ${skipped}, target: ${targetDir}`)
}
