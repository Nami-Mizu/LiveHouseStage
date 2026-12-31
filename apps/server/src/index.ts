import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildApp } from './app.ts'
import { loadConfig } from './config.ts'

const envFile = fileURLToPath(new URL('../../../.env', import.meta.url))
if (existsSync(envFile)) {
  process.loadEnvFile(envFile)
}

const config = loadConfig()
const { app } = await buildApp({ config })

try {
  await app.listen({ host: config.host, port: config.port })
  app.log.info(
    {
      livingRooms: config.livingRooms,
      bedroomRooms: config.bedroomRooms,
      secureCookie: config.secureCookie,
      voiceEnabled: config.livekit !== null,
      backgroundsEnabled: config.backgrounds !== null,
    },
    'LiveHouseStage server ready',
  )
} catch (error) {
  app.log.error(error)
  process.exit(1)
}

async function shutdown(signal: string): Promise<void> {
  app.log.info({ signal }, 'Shutting down')
  try {
    await app.close()
  } finally {
    process.exit(0)
  }
}

process.once('SIGINT', () => {
  void shutdown('SIGINT')
})
process.once('SIGTERM', () => {
  void shutdown('SIGTERM')
})
