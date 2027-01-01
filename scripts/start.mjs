// One-click local launcher for the server, Web client and Electron shell.
// The thin start.bat / start.ps1 / start.sh wrappers call this script.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, statSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const isWindows = process.platform === 'win32'
const allTargets = ['server', 'web', 'desktop']
const localWebUrl = 'http://127.0.0.1:5173'
const desktopWebUrl = (process.env.LHS_DESKTOP_WEB_URL?.trim() || localWebUrl).replace(/\/+$/, '')
const serverPort = Number(process.env.LHS_PORT?.trim() || process.env.PORT?.trim() || 8787)
const serverHost = process.env.LHS_HOST?.trim()
const healthHost =
  serverHost && serverHost !== '0.0.0.0' && serverHost !== '::' ? serverHost : '127.0.0.1'
const healthUrl = `http://${healthHost}:${serverPort}/api/health`

const helpText = `用法：node scripts/start.mjs [all|server|web|desktop ...]

直接运行本脚本且不传参数时启动全部（server + web + desktop）。
通过根目录的 start.bat / start.ps1 / start.sh 启动且不传参数时，默认只启动 web。
也可以只启动指定部分，例如：
  node scripts/start.mjs server
  node scripts/start.mjs server web
  node scripts/start.mjs desktop
  node scripts/start.mjs all

在项目根目录也可以运行：
  start.bat            Windows 命令提示符（默认 web）
  .\\start.ps1           Windows PowerShell（默认 web）
  ./start.sh           Linux/macOS（默认 web）`

function fail(message) {
  throw new Error(message)
}

function parseTargets(args) {
  if (args.includes('--help') || args.includes('-h')) {
    console.log(helpText)
    return null
  }
  if (args.length === 0) {
    return allTargets
  }
  const selected = new Set()
  for (const arg of args) {
    if (arg === 'all') {
      for (const target of allTargets) selected.add(target)
    } else if (allTargets.includes(arg)) {
      selected.add(arg)
    } else {
      fail(`未知启动目标：${arg}。可用目标：all、server、web、desktop`)
    }
  }
  return allTargets.filter((target) => selected.has(target))
}

function checkNodeVersion() {
  const major = Number.parseInt(process.versions.node.split('.')[0] ?? '', 10)
  if (!Number.isInteger(major) || major < 26) {
    fail(`需要 Node.js 26 LTS 或更高版本，当前版本：${process.versions.node}`)
  }
}

function checkDesktopSession(targets) {
  if (!targets.includes('desktop') || process.platform !== 'linux') {
    return
  }
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY) {
    fail(
      '未检测到图形会话（DISPLAY / WAYLAND_DISPLAY），无法启动 Electron。' +
        '可以改用：./start.sh server web',
    )
  }
}

function runPnpmSync(args, options = {}) {
  if (isWindows) {
    // Node warns when shell:true receives an args array, so pass one safe command string.
    return spawnSync(`pnpm ${args.join(' ')}`, {
      cwd: repoRoot,
      shell: true,
      windowsHide: true,
      ...options,
    })
  }
  return spawnSync('pnpm', args, {
    cwd: repoRoot,
    shell: false,
    ...options,
  })
}

function findPnpm() {
  const probe = runPnpmSync(['--version'], { encoding: 'utf8' })
  if (probe.error || probe.status !== 0) {
    fail('未找到 pnpm。请先安装 pnpm 12（例如运行 corepack enable），然后重试。')
  }
  const version = (probe.stdout || '').trim()
  const major = Number.parseInt(version.split('.')[0] ?? '', 10)
  if (!Number.isInteger(major) || major < 12) {
    fail(`需要 pnpm 12 或更高版本，当前版本：${version || '未知'}`)
  }
  return version
}

function isPortOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port })
    const finish = (open) => {
      socket.destroy()
      resolve(open)
    }
    socket.setTimeout(700)
    socket.once('connect', () => finish(true))
    socket.once('timeout', () => finish(false))
    socket.once('error', () => finish(false))
  })
}

async function checkPorts(targets) {
  const checks = []
  if (targets.includes('server')) {
    checks.push([serverPort, '服务端'])
  }
  if (targets.includes('web')) {
    checks.push([5173, 'Web 开发服务器'])
  }
  const seen = new Set()
  for (const [port, label] of checks) {
    if (seen.has(port)) continue
    seen.add(port)
    if (await isPortOpen(port)) {
      fail(
        `端口 ${port} 已被占用（${label}）。请先关闭占用该端口的程序，` +
          '或只启动尚未运行的部分。',
      )
    }
  }
}

function ensureDependencies() {
  const modulesManifest = path.join(repoRoot, 'node_modules', '.modules.yaml')
  const lockfile = path.join(repoRoot, 'pnpm-lock.yaml')
  const needsInstall =
    !existsSync(modulesManifest) ||
    (existsSync(lockfile) && statSync(lockfile).mtimeMs > statSync(modulesManifest).mtimeMs)
  if (!needsInstall) {
    return
  }
  console.log('[start] 检测到依赖缺失或 lockfile 有更新，正在安装依赖…')
  const result = runPnpmSync(['install', ...(existsSync(lockfile) ? ['--frozen-lockfile'] : [])], {
    stdio: 'inherit',
  })
  if (result.error) {
    fail(`无法运行 pnpm install：${result.error.message}`)
  }
  if (result.status !== 0) {
    fail(`依赖安装失败（退出码 ${result.status ?? 'unknown'}）。`)
  }
}

const children = new Map()
let shuttingDown = false

function killProcessTree(child) {
  if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
    return
  }
  if (isWindows) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
      stdio: 'ignore',
      windowsHide: true,
    })
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    // The child may have already exited.
  }
}

function shutdown(code) {
  if (shuttingDown) {
    return
  }
  shuttingDown = true
  console.log('[start] 正在停止已启动的进程…')
  for (const child of children.values()) {
    killProcessTree(child)
  }
  // Give taskkill / process-group signals a moment to finish before exiting.
  setTimeout(
    () => {
      process.exit(code)
    },
    isWindows ? 150 : 350,
  )
}

function startComponent(name, args) {
  console.log(`[start] 启动 ${name}…`)
  const child = isWindows
    ? spawn(`pnpm ${args.join(' ')}`, {
        cwd: repoRoot,
        env: process.env,
        stdio: 'inherit',
        shell: true,
        windowsHide: true,
      })
    : spawn('pnpm', args, {
        cwd: repoRoot,
        env: process.env,
        stdio: 'inherit',
        detached: true,
        windowsHide: true,
      })
  children.set(name, child)

  child.once('error', (error) => {
    if (shuttingDown) return
    console.error(`[start] ${name} 启动失败：${error.message}`)
    shutdown(1)
  })

  child.once('exit', (code, signal) => {
    children.delete(name)
    if (shuttingDown) return
    if (code === 0) {
      console.log(`[start] ${name} 已退出`)
      shutdown(0)
    } else {
      console.error(
        `[start] ${name} 意外退出（${signal ? `signal ${signal}` : `code ${code ?? 'unknown'}`}）`,
      )
      shutdown(1)
    }
  })

  return child
}

function isReachable(url) {
  return fetch(url, { signal: AbortSignal.timeout(2000) })
    .then((response) => response.status < 500)
    .catch(() => false)
}

async function waitForUrl(url, label, timeoutMs = 30_000) {
  if (await isReachable(url)) {
    return
  }
  console.log(`[start] 等待${label}就绪：${url}`)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    await new Promise((resolve) => {
      setTimeout(resolve, 500)
    })
    if (await isReachable(url)) {
      return
    }
  }
  fail(`等待${label}超时：${url}`)
}

async function main() {
  const targets = parseTargets(process.argv.slice(2))
  if (targets === null) {
    return
  }

  checkNodeVersion()
  checkDesktopSession(targets)
  const pnpmVersion = findPnpm()
  await checkPorts(targets)
  ensureDependencies()

  console.log(`[start] LiveHouseStage 本地启动器 · pnpm ${pnpmVersion} · ${targets.join(' + ')}`)

  if (targets.includes('server')) {
    startComponent('服务端', ['run', 'dev:server'])
    await waitForUrl(healthUrl, '服务端')
    console.log(`[start] 服务端：http://${healthHost}:${serverPort}`)
  }

  if (targets.includes('web')) {
    startComponent('Web 开发服务器', ['run', 'dev'])
    await waitForUrl(localWebUrl, 'Web 开发服务器')
    console.log(`[start] Web：${localWebUrl}`)
    if (!targets.includes('server')) {
      console.log('[start] 提示：未启动服务端，Web 的 API / WebSocket 功能需要已有服务端。')
    }
  }

  if (targets.includes('desktop')) {
    if (!targets.includes('web')) {
      await waitForUrl(desktopWebUrl, 'Web 服务')
    }
    startComponent('桌面端', ['run', 'dev:desktop'])
    console.log('[start] 桌面端使用 Electron 加载 Web 客户端。')
  }

  console.log('[start] 已启动。按 Ctrl+C 停止所有已启动的进程。')
  if (targets.length === 3) {
    console.log('[start] 关闭桌面端窗口会同时停止服务端和 Web。')
  }
}

process.once('SIGINT', () => shutdown(0))
process.once('SIGTERM', () => shutdown(0))
if (isWindows) {
  process.once('SIGBREAK', () => shutdown(0))
} else {
  process.once('SIGHUP', () => shutdown(0))
}

main().catch((error) => {
  console.error(`[start] ${error instanceof Error ? error.message : String(error)}`)
  shutdown(1)
})
