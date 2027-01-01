import type { Dirent } from 'node:fs'
import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import type { AvatarModelSummary } from '@lhs/protocol'
import { AppError } from './errors.ts'

const MODEL_FILE_SUFFIX = '.model3.json'
const MAX_MODEL_NAME_LENGTH = 64
const MAX_ID_LENGTH = 128

const MIME_TYPES: Record<string, string> = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.moc3': 'application/octet-stream',
}

interface DiscoveredModel extends AvatarModelSummary {
  directory: string
  modelFile: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidDirectoryName(name: string): boolean {
  if (name.length === 0 || name.length > MAX_ID_LENGTH) {
    return false
  }
  if (name === '.' || name === '..' || name.startsWith('.')) {
    return false
  }
  return !/[\\/\0]/.test(name)
}

function encodeModelUrl(modelId: string, modelFile: string): string {
  return `/api/avatar-models/${encodeURIComponent(modelId)}/files/${encodeURIComponent(modelFile)}`
}

function getMimeType(filename: string): string {
  return MIME_TYPES[path.extname(filename).toLowerCase()] ?? 'application/octet-stream'
}

function modelNotFound(): AppError {
  return new AppError('AVATAR_MODEL_NOT_FOUND', '化身模型不存在，请刷新列表后重试', 404)
}

function modelFileNotFound(): AppError {
  return new AppError('AVATAR_MODEL_FILE_NOT_FOUND', '模型文件不存在', 404)
}

function splitModelFilePath(requestPath: string): string[] {
  if (
    requestPath.length === 0 ||
    requestPath.length > 1024 ||
    requestPath.includes('\\') ||
    requestPath.includes('\0')
  ) {
    throw modelFileNotFound()
  }
  const segments = requestPath.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    throw modelFileNotFound()
  }
  return segments
}

/**
 * Scans a local directory on each request so models added while the server is running
 * show up in the settings page without a restart. Only the server reads the filesystem;
 * the browser receives authenticated, read-only file URLs.
 */
export class AvatarModelService {
  private readonly directory: string

  constructor(directory: string) {
    this.directory = directory
  }

  async list(): Promise<AvatarModelSummary[]> {
    return (await this.discover()).map(({ id, name, modelUrl }) => ({ id, name, modelUrl }))
  }

  async read(modelId: string, requestPath: string): Promise<{ bytes: Buffer; mime: string }> {
    const segments = splitModelFilePath(requestPath)
    const model = (await this.discover()).find((entry) => entry.id === modelId)
    if (!model) {
      throw modelNotFound()
    }

    let rootReal: string
    let fileReal: string
    try {
      rootReal = await realpath(model.directory)
      fileReal = await realpath(path.resolve(model.directory, ...segments))
    } catch {
      throw modelFileNotFound()
    }

    if (fileReal !== rootReal && !fileReal.startsWith(`${rootReal}${path.sep}`)) {
      throw modelFileNotFound()
    }

    let fileStat: Awaited<ReturnType<typeof stat>>
    try {
      fileStat = await stat(fileReal)
    } catch {
      throw modelFileNotFound()
    }
    if (!fileStat.isFile()) {
      throw modelFileNotFound()
    }

    try {
      return { bytes: await readFile(fileReal), mime: getMimeType(fileReal) }
    } catch {
      throw modelFileNotFound()
    }
  }

  private async discover(): Promise<DiscoveredModel[]> {
    let entries: Dirent[]
    try {
      entries = await readdir(this.directory, { withFileTypes: true })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return []
      }
      throw new AppError('AVATAR_MODELS_UNAVAILABLE', '自定义模型目录暂时不可用', 503)
    }

    const models: DiscoveredModel[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || !isValidDirectoryName(entry.name)) {
        continue
      }

      const directory = path.join(this.directory, entry.name)
      let modelFiles: string[]
      try {
        modelFiles = (await readdir(directory, { withFileTypes: true }))
          .filter((file) => {
            const lowerName = file.name.toLowerCase()
            return (
              file.isFile() &&
              (lowerName === 'model3.json' || lowerName.endsWith(MODEL_FILE_SUFFIX))
            )
          })
          .map((file) => file.name)
          .sort((left, right) => {
            const leftIsDefault = left.toLowerCase() === 'model3.json'
            const rightIsDefault = right.toLowerCase() === 'model3.json'
            if (leftIsDefault !== rightIsDefault) {
              return leftIsDefault ? -1 : 1
            }
            return left.localeCompare(right)
          })
      } catch {
        continue
      }

      const modelFile = modelFiles[0]
      if (!modelFile) {
        continue
      }

      let parsed: unknown
      try {
        const raw = await readFile(path.join(directory, modelFile), 'utf8')
        parsed = JSON.parse(raw.replace(/^\uFEFF/, ''))
      } catch {
        continue
      }
      if (!isRecord(parsed) || !isRecord(parsed.FileReferences)) {
        continue
      }

      const rawName = typeof parsed.Name === 'string' ? parsed.Name.trim() : ''
      const name = (rawName || entry.name).slice(0, MAX_MODEL_NAME_LENGTH)
      models.push({
        id: entry.name,
        name,
        modelUrl: encodeModelUrl(entry.name, modelFile),
        directory,
        modelFile,
      })
    }

    return models.sort((left, right) => left.name.localeCompare(right.name, 'zh-CN'))
  }
}
