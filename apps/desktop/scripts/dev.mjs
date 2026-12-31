// Starts the Electron shell after the TypeScript sources have been built.
// Run the Web dev server (`pnpm dev` at the repository root) in another terminal;
// this script waits for it briefly and then launches Electron.
import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import electronPath from 'electron'

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const env = { ...process.env }
// Some CI/agent shells set this; it makes Electron run as plain Node.js.
delete env.ELECTRON_RUN_AS_NODE

const configured = (env.LHS_DESKTOP_WEB_URL ?? '').trim()
const target = configured === '' ? 'http://127.0.0.1:5173' : configured

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function isReachable(url) {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(3000) })
    return response.status < 500
  } catch {
    return false
  }
}

async function waitForWebApp(url, timeoutMs) {
  if (await isReachable(url)) return true
  console.log(`[desktop] Waiting for the Web app at ${url} ...`)
  console.log('[desktop] Start it with "pnpm dev" in another terminal at the repository root.')
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await sleep(750)
    if (await isReachable(url)) return true
  }
  return false
}

const ready = await waitForWebApp(target, 30_000)
if (!ready) {
  console.warn('[desktop] The Web app did not respond yet; starting Electron anyway.')
}

let exiting = false
const child = spawn(electronPath, ['.'], { cwd: appDir, env, stdio: 'inherit' })

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!exiting && child.pid !== undefined) child.kill(signal)
  })
}

child.on('error', (error) => {
  exiting = true
  console.error(`[desktop] Failed to start Electron: ${error.message}`)
  process.exit(1)
})

child.on('close', (code, signal) => {
  exiting = true
  if (code !== null) {
    process.exit(code)
  }
  console.error(`[desktop] Electron exited with signal ${signal}`)
  process.exit(1)
})
