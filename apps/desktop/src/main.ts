import path from 'node:path'
import {
  app,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  type MediaAccessPermissionRequest,
  Menu,
  type MenuItemConstructorOptions,
  session,
  shell,
} from 'electron'
import {
  APP_NAME,
  type ChooserInit,
  type ChooserSubmitResult,
  clearUserWebUrl,
  defaultWebUrl,
  envWebUrl,
  resolveWebConfig,
  saveUserWebUrl,
  WEB_URL_ENV,
  type WebConfig,
} from './config'
import { normalizeServerAddress, normalizeWebOrigin, parseHttpUrl } from './web-url'

/**
 * The Web client is loaded directly from its own origin, so `/api` and `/ws`
 * stay same-origin and no API paths are rewritten. This process only wraps it:
 * the page is treated as untrusted web content (no Node.js, sandboxed) and gets
 * only a tiny bridge that asks the main process to open the trusted chooser. It
 * remains limited to the one origin the user configured.
 */

let mainWindow: BrowserWindow | null = null
let chooserWindow: BrowserWindow | null = null
let chooserCanCancel = false
let activeOrigin: string | null = null

interface NavigationEvent {
  url: string
  isMainFrame: boolean
  preventDefault(): void
}

// A packaged app must not be able to escalate through the renderer sandbox.
app.setName(APP_NAME)
app.enableSandbox()

// Keep development state (cookies, saved server choice) apart from an installed app.
if (!app.isPackaged) {
  app.setPath('userData', path.join(app.getPath('appData'), `${APP_NAME}-dev`))
}

function isActiveOrigin(origin: string | null): boolean {
  return activeOrigin !== null && origin === activeOrigin
}

function isActiveOriginUrl(rawUrl: string): boolean {
  return isActiveOrigin(normalizeWebOrigin(rawUrl))
}

/**
 * Uses the security origin supplied by Electron when present; only falls back
 * to the frame URL when the API did not report an origin.
 */
function verifiedOrigin(
  securityOrigin: string | undefined,
  fallback: string | undefined,
): string | null {
  const value = securityOrigin !== undefined && securityOrigin !== '' ? securityOrigin : fallback
  return normalizeWebOrigin(value)
}

function openExternalUrl(rawUrl: string): void {
  const url = parseHttpUrl(rawUrl)
  if (url === null) return
  void shell.openExternal(url.toString()).catch(() => undefined)
}

/**
 * New windows are never created in the app. External http(s) links open in the
 * system browser; every other scheme (file:, javascript:, custom protocols) is
 * dropped.
 */
function installWebContentsDefaults(): void {
  app.on('web-contents-created', (_event, contents) => {
    contents.setWindowOpenHandler(({ url }) => {
      openExternalUrl(url)
      return { action: 'deny' }
    })
    contents.on('will-attach-webview', (event) => {
      event.preventDefault()
    })
  })
}

/**
 * Permission policy: deny everything except the microphone, and only for the
 * currently loaded Web origin. Camera, screen capture, notifications, clipboard
 * and location stay denied. The check handler answers permission status queries
 * (navigator.permissions.query and API pre-checks); the request handler decides
 * actual access. LiveKit needs both to see a usable microphone.
 */
function installPermissionHandlers(): void {
  const ses = session.defaultSession

  ses.setPermissionCheckHandler((_webContents, permission, requestingOrigin, details) => {
    if (permission !== 'media') return false
    const origin = verifiedOrigin(details.securityOrigin, requestingOrigin)
    return isActiveOrigin(origin) && details.mediaType === 'audio'
  })

  ses.setPermissionRequestHandler((_webContents, permission, callback, details) => {
    if (permission !== 'media') {
      callback(false)
      return
    }
    const media = details as MediaAccessPermissionRequest
    const origin = verifiedOrigin(media.securityOrigin, media.requestingUrl)
    const mediaTypes = media.mediaTypes ?? []
    const audioOnly = mediaTypes.length > 0 && mediaTypes.every((type) => type === 'audio')
    callback(isActiveOrigin(origin) && audioOnly)
  })
}

function guardNavigation(details: NavigationEvent): void {
  if (isActiveOriginUrl(details.url)) return
  details.preventDefault()
  if (details.isMainFrame) openExternalUrl(details.url)
}

function createMainWindow(): void {
  const win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    show: false,
    title: APP_NAME,
    backgroundColor: '#111111',
    webPreferences: {
      // The remote page gets no Node.js. Its only desktop API is the preload
      // bridge, which can only open the trusted server chooser.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      webviewTag: false,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'desktop-preload.js'),
    },
  })
  mainWindow = win

  win.on('ready-to-show', () => {
    win.show()
  })
  // Keep one stable app title instead of page-controlled window titles.
  win.on('page-title-updated', (event) => {
    event.preventDefault()
    win.setTitle(APP_NAME)
  })
  win.on('closed', () => {
    if (mainWindow === win) mainWindow = null
  })

  const contents = win.webContents
  contents.on('will-navigate', (details) => guardNavigation(details))
  contents.on('will-redirect', (details) => guardNavigation(details))
  contents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
    // -3 is ERR_ABORTED, which happens for harmless superseded navigations.
    if (!isMainFrame || errorCode === -3) return
    win.show()
    const options = {
      type: 'warning' as const,
      title: APP_NAME,
      message: `Could not load ${activeOrigin ?? 'the server'}`,
      detail:
        `Error ${errorCode}: ${errorDescription}\n\nURL: ${validatedURL}\n\n` +
        'Check that the server is running and the address is correct, or use Server > Switch Server... to choose another address.',
    }
    void dialog.showMessageBox(win, options)
  })
}

function loadMain(config: WebConfig): void {
  activeOrigin = config.origin
  if (mainWindow === null || mainWindow.isDestroyed()) createMainWindow()
  const win = mainWindow
  if (win === null) return
  // Failures surface through did-fail-load above.
  void win.loadURL(config.origin).catch(() => undefined)
}

function closeChooser(): void {
  const win = chooserWindow
  chooserWindow = null
  if (win !== null && !win.isDestroyed()) win.close()
}

function openChooser(canCancel: boolean): void {
  if (chooserWindow !== null && !chooserWindow.isDestroyed()) {
    chooserWindow.focus()
    return
  }
  chooserCanCancel = canCancel
  const win = new BrowserWindow({
    width: 560,
    height: 380,
    minWidth: 480,
    minHeight: 320,
    show: false,
    title: `${APP_NAME} - Choose Server`,
    backgroundColor: '#111111',
    parent: mainWindow ?? undefined,
    modal: mainWindow !== null,
    maximizable: false,
    webPreferences: {
      // Only this local page gets a preload, and only the chooser API.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      webviewTag: false,
      devTools: !app.isPackaged,
      preload: path.join(__dirname, 'preload.js'),
    },
  })
  chooserWindow = win
  win.removeMenu()
  win.on('ready-to-show', () => {
    win.show()
  })
  win.on('closed', () => {
    if (chooserWindow === win) chooserWindow = null
  })
  // The local chooser never navigates away from its own file.
  win.webContents.on('will-navigate', (details) => details.preventDefault())
  win.webContents.on('will-redirect', (details) => details.preventDefault())
  void win.loadFile(path.join(app.getAppPath(), 'resources', 'chooser.html')).catch(() => undefined)
}

function isChooserSender(event: IpcMainInvokeEvent): boolean {
  return (
    chooserWindow !== null &&
    !chooserWindow.isDestroyed() &&
    event.sender === chooserWindow.webContents
  )
}

function isMainWindowSender(event: IpcMainInvokeEvent): boolean {
  return (
    mainWindow !== null &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  )
}

function registerIpc(): void {
  ipcMain.handle('lhs:desktop:open-server-chooser', (event): void => {
    if (!isMainWindowSender(event)) throw new Error('Unexpected request')
    switchServer()
  })

  ipcMain.handle('lhs:chooser:init', (event): ChooserInit => {
    if (!isChooserSender(event)) throw new Error('Unexpected request')
    const config = resolveWebConfig()
    return {
      currentUrl: config.origin,
      defaultUrl: defaultWebUrl(),
      canCancel: chooserCanCancel,
    }
  })

  ipcMain.handle('lhs:chooser:submit', (event, rawUrl: unknown): ChooserSubmitResult => {
    if (!isChooserSender(event)) return { ok: false, error: 'Unexpected request.' }

    if (rawUrl === null) {
      clearUserWebUrl()
    } else if (typeof rawUrl === 'string') {
      const origin = normalizeServerAddress(rawUrl)
      if (origin === null) {
        return {
          ok: false,
          error:
            'Enter a server IP or http(s) address, for example 192.168.1.20 or https://live.example.com.',
        }
      }
      try {
        saveUserWebUrl(origin)
      } catch {
        return { ok: false, error: 'Could not save the server address. Check disk permissions.' }
      }
    } else {
      return { ok: false, error: 'Enter a server address.' }
    }

    const config = resolveWebConfig()
    closeChooser()
    // Let the IPC reply reach the renderer before the window goes away.
    setImmediate(() => loadMain(config))
    return { ok: true }
  })

  ipcMain.handle('lhs:chooser:cancel', (event): void => {
    if (!isChooserSender(event) || !chooserCanCancel) return
    closeChooser()
  })
}

function switchServer(): void {
  const pinned = envWebUrl()
  if (pinned !== null) {
    const options = {
      type: 'info' as const,
      title: APP_NAME,
      message: 'The server is fixed by the environment',
      detail:
        `${WEB_URL_ENV} pins the Web origin to ${pinned}. ` +
        `Unset ${WEB_URL_ENV} and restart the app to choose another server.`,
    }
    if (mainWindow !== null && !mainWindow.isDestroyed())
      void dialog.showMessageBox(mainWindow, options)
    else void dialog.showMessageBox(options)
    return
  }
  openChooser(true)
}

function installMenu(): void {
  const editSubmenu: MenuItemConstructorOptions[] = [
    { role: 'undo' },
    { role: 'redo' },
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    { role: 'selectAll' },
  ]
  const viewSubmenu: MenuItemConstructorOptions[] = [
    { role: 'togglefullscreen' },
    { type: 'separator' },
    { role: 'resetZoom' },
    { role: 'zoomIn' },
    { role: 'zoomOut' },
  ]
  if (!app.isPackaged) {
    viewSubmenu.push({ type: 'separator' }, { role: 'toggleDevTools' })
  }
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'Server',
      submenu: [
        { label: 'Switch Server...', click: () => switchServer() },
        { type: 'separator' },
        {
          label: 'Reload Web App',
          accelerator: 'CmdOrCtrl+R',
          click: () => {
            if (mainWindow !== null && !mainWindow.isDestroyed()) mainWindow.webContents.reload()
          },
        },
      ],
    },
    { label: 'Edit', submenu: editSubmenu },
    { label: 'View', submenu: viewSubmenu },
  ]
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

function bootstrap(): void {
  installMenu()
  installPermissionHandlers()
  registerIpc()

  const config = resolveWebConfig()
  loadMain(config)
}

function focusExistingWindow(): void {
  const win = mainWindow ?? chooserWindow
  if (win === null || win.isDestroyed()) return
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    focusExistingWindow()
  })
  app.on('window-all-closed', () => {
    // Windows and Linux: closing the app window ends the shell.
    app.quit()
  })
  installWebContentsDefaults()
  void app
    .whenReady()
    .then(bootstrap)
    .catch((error: unknown) => {
      console.error(`[${APP_NAME}] Failed to start:`, error)
      app.quit()
    })
}
