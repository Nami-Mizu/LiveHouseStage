/**
 * Prepares local runtime assets for the web app.
 *
 * - Backgrounds are copied from the local `asset` folder (never committed): bedroom
 *   views are purchased assets, and living-room views are used with the cooperation
 *   of the artist 考拉Koala, credited in the project.
 * - The active Live2D avatar is built from its configured source: either the public
 *   `content/avatars` tree or a local-only `asset` model. Runtime output (renamed ASCII
 *   files plus a generated model3.json) is gitignored.
 */

import { existsSync } from 'node:fs'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sourceDir = path.resolve(process.env.LHS_ASSET_DIR ?? path.join(repoRoot, '..', 'asset'))
const webRoot = path.join(repoRoot, 'apps', 'web')
const targetDir = path.join(webRoot, 'public', 'media')
const avatarConfigPath = path.join(webRoot, 'avatar.config.json')

/** source filename -> public filename */
const assets = {
  'room_day.jpg': 'modern-day.jpg',
  'room_night.jpg': 'modern-dusk.jpg',
  'room_midnight.jpg': 'modern-midnight.jpg',
  'room_midnight_light_1.jpg': 'modern-midnight-lamp.jpg',
  'room_midnight_light_2.jpg': 'modern-midnight-ceiling.jpg',
  'livingroom_day.png': 'livingroom-day.png',
  'livingroom_night.png': 'livingroom-night.png',
  'livingroom_midnight_light.png': 'livingroom-midnight-light.png',
  'livingroom_midnight.png': 'livingroom-midnight.png',
}

/** @param {string} value */
function isSafeId(value) {
  return /^[a-zA-Z0-9_-]+$/.test(value)
}

/**
 * Copies a file unless the target already has the same size and is at least as new.
 * Returns whether a copy happened.
 */
async function copyIfChanged(source, target, label) {
  const [fromStat, toStat] = await Promise.all([
    stat(source),
    existsSync(target) ? stat(target) : Promise.resolve(null),
  ])
  if (toStat && toStat.size === fromStat.size && toStat.mtimeMs >= fromStat.mtimeMs) {
    return false
  }

  await mkdir(path.dirname(target), { recursive: true })
  await copyFile(source, target)
  console.log(`[assets] ${label} -> ${path.relative(webRoot, target)}`)
  return true
}

async function syncBackgrounds() {
  if (!existsSync(sourceDir)) {
    console.warn(`[assets] background folder not found: ${sourceDir} (backgrounds skipped)`)
    return { copied: 0, skipped: 0 }
  }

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

    if (await copyIfChanged(source, target, from)) {
      copied += 1
    } else {
      skipped += 1
    }
  }

  return { copied, skipped }
}

/**
 * Builds the runtime model wrapper from the active avatar configuration:
 * - renames files to ASCII paths so URLs stay stable
 * - adds the idle motion (if configured), action motions and curated expressions
 * - leaves the source model itself untouched
 */
async function syncAvatar() {
  const config = JSON.parse(await readFile(avatarConfigPath, 'utf8'))
  if (!config.source) {
    console.warn('[assets] avatar source is not configured (avatar stays on fallback)')
    return { copied: 0, skipped: 0 }
  }

  const settingsPath =
    config.sourceBase === 'repo'
      ? path.join(repoRoot, config.source)
      : path.join(sourceDir, config.source)
  if (!existsSync(settingsPath)) {
    console.warn(`[assets] live2d model missing: ${settingsPath} (avatar stays on fallback)`)
    return { copied: 0, skipped: 0 }
  }

  const sourceModelDir = path.dirname(settingsPath)
  const settings = JSON.parse((await readFile(settingsPath, 'utf8')).replace(/^\uFEFF/, ''))
  const refs = settings.FileReferences ?? {}
  const targetModelDir = path.join(webRoot, 'public', 'models', config.slug)
  await mkdir(targetModelDir, { recursive: true })

  let copied = 0
  let skipped = 0
  const count = (changed) => {
    if (changed) {
      copied += 1
    } else {
      skipped += 1
    }
  }

  if (refs.Moc) {
    count(
      await copyIfChanged(
        path.join(sourceModelDir, refs.Moc),
        path.join(targetModelDir, 'model.moc3'),
        refs.Moc,
      ),
    )
  }

  const textures = []
  for (const texture of refs.Textures ?? []) {
    const name = path.basename(texture)
    count(
      await copyIfChanged(
        path.join(sourceModelDir, texture),
        path.join(targetModelDir, 'textures', name),
        texture,
      ),
    )
    textures.push(`textures/${name}`)
  }

  const fileReferences = {
    Moc: 'model.moc3',
    Textures: textures,
  }

  if (refs.Physics) {
    count(
      await copyIfChanged(
        path.join(sourceModelDir, refs.Physics),
        path.join(targetModelDir, 'physics3.json'),
        refs.Physics,
      ),
    )
    fileReferences.Physics = 'physics3.json'
  }

  if (refs.DisplayInfo) {
    count(
      await copyIfChanged(
        path.join(sourceModelDir, refs.DisplayInfo),
        path.join(targetModelDir, 'cdi3.json'),
        refs.DisplayInfo,
      ),
    )
    fileReferences.DisplayInfo = 'cdi3.json'
  }

  const motions = {}

  if (config.idleMotion) {
    const idleSource = path.join(sourceModelDir, config.idleMotion)
    if (existsSync(idleSource)) {
      count(
        await copyIfChanged(
          idleSource,
          path.join(targetModelDir, 'motions', 'idle.motion3.json'),
          config.idleMotion,
        ),
      )
      motions.Idle = [
        {
          File: 'motions/idle.motion3.json',
          FadeInTime: 0.8,
          FadeOutTime: 0.8,
        },
      ]
    } else {
      console.warn(`[assets] idle motion missing: ${config.idleMotion}`)
    }
  }

  for (const motion of config.motions ?? []) {
    if (!motion.id || !motion.file || !isSafeId(motion.id)) {
      console.warn(`[assets] invalid motion: ${JSON.stringify(motion)} (skipped)`)
      continue
    }
    const motionSource = path.join(sourceModelDir, motion.file)
    if (!existsSync(motionSource)) {
      console.warn(`[assets] missing motion: ${motion.file} (skipped ${motion.id})`)
      continue
    }
    const targetName = `${motion.id}.motion3.json`
    count(
      await copyIfChanged(
        motionSource,
        path.join(targetModelDir, 'motions', targetName),
        motion.file,
      ),
    )
    motions[motion.id] = [
      {
        File: `motions/${targetName}`,
        FadeInTime: 0.4,
        FadeOutTime: 0.7,
      },
    ]
  }

  if (Object.keys(motions).length > 0) {
    fileReferences.Motions = motions
  }

  const expressions = []
  for (const expression of config.expressions ?? []) {
    if (!expression.file) {
      continue
    }
    if (!isSafeId(expression.id)) {
      console.warn(`[assets] invalid expression id: ${expression.id} (skipped)`)
      continue
    }
    const source = path.join(sourceModelDir, expression.file)
    if (!existsSync(source)) {
      console.warn(`[assets] missing expression: ${expression.file} (skipped ${expression.id})`)
      continue
    }
    count(
      await copyIfChanged(
        source,
        path.join(targetModelDir, 'expressions', `${expression.id}.exp3.json`),
        expression.file,
      ),
    )
    expressions.push({
      Name: expression.id,
      File: `expressions/${expression.id}.exp3.json`,
    })
  }

  if (expressions.length > 0) {
    fileReferences.Expressions = expressions
  }

  const wrapper = {
    Version: settings.Version ?? 3,
    Name: config.name,
    FileReferences: fileReferences,
    Groups: settings.Groups ?? [],
  }
  const wrapperPath = path.join(targetModelDir, 'model3.json')
  const wrapperText = `${JSON.stringify(wrapper, null, 2)}\n`
  const existing = existsSync(wrapperPath) ? await readFile(wrapperPath, 'utf8') : null
  if (existing !== wrapperText) {
    await writeFile(wrapperPath, wrapperText, 'utf8')
    console.log(`[assets] ${config.slug}/model3.json (runtime wrapper)`)
  }

  return { copied, skipped }
}

const backgrounds = await syncBackgrounds()
const avatar = await syncAvatar()
console.log(
  `[assets] copied ${backgrounds.copied + avatar.copied}, unchanged ${backgrounds.skipped + avatar.skipped}, target: ${path.join(webRoot, 'public')}`,
)
