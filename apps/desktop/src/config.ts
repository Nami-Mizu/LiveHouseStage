import fs from 'node:fs'
import path from 'node:path'
import { app } from 'electron'
import { normalizeWebOrigin } from './web-url'

export const APP_NAME = 'LiveHouseStage'
/** Runtime override; also read at build time by scripts/prepare-build-config.mjs. */
export const WEB_URL_ENV = 'LHS_DESKTOP_WEB_URL'
/** Vite dev server started by `pnpm dev` at the repository root. */
export const DEV_WEB_URL = 'http://127.0.0.1:5173'
/** Built-in official Web origin used by installed builds without an override. */
export const OFFICIAL_WEB_URL = 'https://livehousestage.top'

const SETTINGS_FILE = 'settings.json'
const BUILD_CONFIG_FILE = 'build-config.json'

export type WebConfigSource = 'env' | 'user' | 'build' | 'development-default' | 'official-default'

export interface WebConfig {
  origin: string
  source: WebConfigSource
}

export interface ChooserInit {
  /** The server currently in use (or the default shown on first run). */
  currentUrl: string
  /** The build-time (or development) default, used by the "Use default" action. */
  defaultUrl: string
  canCancel: boolean
}

export type ChooserSubmitResult = { ok: true } | { ok: false; error: string }

function readJsonFile(file: string): unknown {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as unknown
  } catch {
    return null
  }
}

function readWebUrlField(file: string): string | null {
  const data = readJsonFile(file)
  if (data === null || typeof data !== 'object') return null
  return normalizeWebOrigin((data as { webUrl?: unknown }).webUrl)
}

function settingsPath(): string {
  return path.join(app.getPath('userData'), SETTINGS_FILE)
}

/** URL chosen by the user in the server chooser, if any. */
export function loadUserWebUrl(): string | null {
  return readWebUrlField(settingsPath())
}

export function saveUserWebUrl(value: string): string {
  const origin = normalizeWebOrigin(value)
  if (origin === null) throw new Error('Not a valid http(s) Web URL')
  const file = settingsPath()
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const temporary = `${file}.tmp`
  fs.writeFileSync(temporary, `${JSON.stringify({ webUrl: origin }, null, 2)}\n`, 'utf8')
  fs.renameSync(temporary, file)
  return origin
}

export function clearUserWebUrl(): void {
  fs.rmSync(settingsPath(), { force: true })
}

/** URL baked in when the app was packaged (see scripts/prepare-build-config.mjs). */
export function loadBuildWebUrl(): string | null {
  return readWebUrlField(path.join(app.getAppPath(), BUILD_CONFIG_FILE))
}

/** Runtime override from the environment. */
export function envWebUrl(): string | null {
  return normalizeWebOrigin(process.env[WEB_URL_ENV])
}

/** Default used by the chooser when the user has not saved a choice. */
export function defaultWebUrl(): string {
  return loadBuildWebUrl() ?? (app.isPackaged ? OFFICIAL_WEB_URL : DEV_WEB_URL)
}

/**
 * Resolution order: runtime env override > user's saved server > build-time URL
 * > official server (packaged only) > Vite dev server (unpackaged only).
 */
export function resolveWebConfig(): WebConfig {
  const env = envWebUrl()
  if (env !== null) return { origin: env, source: 'env' }

  const user = loadUserWebUrl()
  if (user !== null) return { origin: user, source: 'user' }

  const build = loadBuildWebUrl()
  if (build !== null) return { origin: build, source: 'build' }

  if (app.isPackaged) return { origin: OFFICIAL_WEB_URL, source: 'official-default' }

  return { origin: DEV_WEB_URL, source: 'development-default' }
}
