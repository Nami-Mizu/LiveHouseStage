import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import type { BackgroundConfig } from './config.ts'
import { AppError } from './errors.ts'

const MAGIC = Buffer.from('LHSBG01\n', 'ascii')
const NONCE_BYTES = 12
const TAG_BYTES = 16
const HEADER_BYTES = MAGIC.length + NONCE_BYTES + TAG_BYTES
const ALGORITHM = 'aes-256-gcm'
const ALLOWED_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp'])
const SAFE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/
const SAFE_FILE = /^[a-z0-9][a-z0-9-]*\.(?:jpe?g|png|webp)\.enc$/
const SHA256_HEX = /^[0-9a-f]{64}$/

interface BackgroundManifestEntry {
  file: string
  mime: string
  sourceSha256: string
  plainBytes: number
}

export interface BackgroundManifest {
  version: 1
  algorithm: 'aes-256-gcm'
  keyFingerprint: string
  assets: Record<string, BackgroundManifestEntry>
}

function sha256Hex(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex')
}

function aadFor(sceneId: string): Buffer {
  return Buffer.from(`lhs-background-v1:${sceneId}`, 'utf8')
}

export function encryptBackground(sceneId: string, plain: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) {
    throw new Error('background key must be exactly 32 bytes')
  }
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv(ALGORITHM, key, nonce)
  cipher.setAAD(aadFor(sceneId))
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()])
  const tag = cipher.getAuthTag()
  return Buffer.concat([MAGIC, nonce, tag, ciphertext])
}

export function decryptBackground(sceneId: string, encrypted: Buffer, key: Buffer): Buffer {
  if (key.length !== 32) {
    throw new Error('background key must be exactly 32 bytes')
  }
  if (encrypted.length < HEADER_BYTES) {
    throw new Error('encrypted background is truncated')
  }
  if (!encrypted.subarray(0, MAGIC.length).equals(MAGIC)) {
    throw new Error('encrypted background has an unknown format')
  }

  const nonce = encrypted.subarray(MAGIC.length, MAGIC.length + NONCE_BYTES)
  const tag = encrypted.subarray(MAGIC.length + NONCE_BYTES, MAGIC.length + NONCE_BYTES + TAG_BYTES)
  const ciphertext = encrypted.subarray(HEADER_BYTES)
  const decipher = createDecipheriv(ALGORITHM, key, nonce)
  decipher.setAAD(aadFor(sceneId))
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()])
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseManifest(value: unknown): BackgroundManifest {
  if (!isRecord(value)) {
    throw new Error('background manifest must be an object')
  }
  if (value.version !== 1 || value.algorithm !== ALGORITHM) {
    throw new Error('background manifest has an unsupported version or algorithm')
  }
  if (typeof value.keyFingerprint !== 'string' || !SHA256_HEX.test(value.keyFingerprint)) {
    throw new Error('background manifest has an invalid key fingerprint')
  }
  if (!isRecord(value.assets)) {
    throw new Error('background manifest assets must be an object')
  }

  const assets: Record<string, BackgroundManifestEntry> = {}
  for (const [sceneId, rawEntry] of Object.entries(value.assets)) {
    if (!SAFE_ID.test(sceneId) || !isRecord(rawEntry)) {
      throw new Error(`background manifest entry is invalid: ${sceneId}`)
    }
    const { file, mime, sourceSha256, plainBytes } = rawEntry
    if (
      typeof file !== 'string' ||
      !SAFE_FILE.test(file) ||
      typeof mime !== 'string' ||
      !ALLOWED_MIMES.has(mime) ||
      typeof sourceSha256 !== 'string' ||
      !SHA256_HEX.test(sourceSha256) ||
      typeof plainBytes !== 'number' ||
      !Number.isInteger(plainBytes) ||
      plainBytes <= 0
    ) {
      throw new Error(`background manifest entry is invalid: ${sceneId}`)
    }
    assets[sceneId] = { file, mime, sourceSha256, plainBytes }
  }

  return {
    version: 1,
    algorithm: ALGORITHM,
    keyFingerprint: value.keyFingerprint,
    assets,
  }
}

/**
 * Keeps the background key on the server and decrypts the committed ciphertexts on demand.
 * A missing key leaves the service disabled; clients fall back to their gradient backgrounds.
 */
export class BackgroundAssetService {
  private readonly key: Buffer
  private readonly manifest: BackgroundManifest
  private readonly directory: string

  constructor(config: BackgroundConfig) {
    this.directory = config.directory
    this.key = config.key
    if (this.key.length !== 32) {
      throw new Error('LHS_ASSET_KEY 必须是 32 字节密钥的 base64 编码')
    }

    const manifestPath = path.join(this.directory, 'manifest.json')
    let parsed: unknown
    try {
      parsed = JSON.parse(readFileSync(manifestPath, 'utf8'))
    } catch {
      throw new Error(`无法读取背景素材清单: ${manifestPath}`)
    }
    this.manifest = parseManifest(parsed)

    if (this.manifest.keyFingerprint !== sha256Hex(this.key)) {
      throw new Error('LHS_ASSET_KEY 与背景素材清单中的密钥指纹不匹配')
    }

    for (const [sceneId, entry] of Object.entries(this.manifest.assets)) {
      if (!existsSync(path.join(this.directory, entry.file))) {
        throw new Error(`背景密文缺失: ${sceneId} (${entry.file})`)
      }
    }
  }

  async read(sceneId: string): Promise<{ bytes: Buffer; mime: string }> {
    const entry = this.manifest.assets[sceneId]
    if (!entry) {
      throw new AppError('BACKGROUND_NOT_FOUND', '背景素材不存在', 404)
    }

    let encrypted: Buffer
    try {
      encrypted = await readFile(path.join(this.directory, entry.file))
    } catch {
      throw new AppError('BACKGROUNDS_UNAVAILABLE', '背景素材暂时不可用', 503)
    }

    let bytes: Buffer
    try {
      bytes = decryptBackground(sceneId, encrypted, this.key)
    } catch {
      throw new AppError('BACKGROUNDS_UNAVAILABLE', '背景素材暂时不可用', 503)
    }
    if (bytes.length !== entry.plainBytes) {
      throw new AppError('BACKGROUNDS_UNAVAILABLE', '背景素材暂时不可用', 503)
    }

    return { bytes, mime: entry.mime }
  }
}
