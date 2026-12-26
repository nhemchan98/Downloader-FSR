import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeImage, Notification, session, shell, Tray } from 'electron'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import { AppUpdateService } from './app-updater'
import { DownloaderService } from './downloader'
import { assertSafeDirectoryPath, assertSafeMediaFilePath, assertSafeRevealPath, assertTrustedSender, isTrustedRendererUrl } from './security'
import { ToolUpdateService } from './updater'

const APP_ID = 'com.downloaderfsr.desktop'
const RENDERER_HTML_PATH = join(__dirname, '../renderer/index.html')
let mainWindow: BrowserWindow | null = null
let tray: Tray | null = null
let isQuitting = false
let trayNotified = false
let service: DownloaderService
let updater: ToolUpdateService
let appUpdater: AppUpdateService

function resolveAppIcon() {
  const candidates = [
    join(process.resourcesPath, 'icons', 'Downloader.png'),
    join(__dirname, '../../resources/assets/icons/Downloader.png'),
    join(app.getAppPath(), 'resources', 'assets', 'icons', 'Downloader.png')
  ]
  for (const candidate of candidates) {
    if (!existsSync(candidate)) continue
    const img = nativeImage.createFromPath(candidate)
    if (!img.isEmpty()) return img
  }
  return undefined
}

function createWindow() {
  const icon = resolveAppIcon()
  mainWindow = new BrowserWindow({
    width: 1120, height: 740, minWidth: 860, minHeight: 620, show: false,
    autoHideMenuBar: true,
    title: 'Downloader', backgroundColor: '#f4f6fb', icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false
    }
  })
  mainWindow.once('ready-to-show', () => mainWindow?.show())
  mainWindow.on('close', event => {
    if (!isQuitting && service?.getSettings().minimizeToTray) {
      event.preventDefault()
      mainWindow?.hide()
      if (!trayNotified && Notification.isSupported()) {
        trayNotified = true
        new Notification({
          title: 'Downloader',
          body: 'Downloader is still running in the system tray.',
          icon: resolveAppIcon()
        }).show()
      }
    }
  })
  mainWindow.on('closed', () => { mainWindow = null })
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url, RENDERER_HTML_PATH)) event.preventDefault()
  })
  mainWindow.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedRendererUrl(url, RENDERER_HTML_PATH)) event.preventDefault()
  })
  if (process.env.ELECTRON_RENDERER_URL) void mainWindow.loadURL(process.env.ELECTRON_RENDERER_URL)
  else void mainWindow.loadFile(RENDERER_HTML_PATH)
}

const analyzeSchema = z.object({ url: z.string().trim().url().max(4096) })
const enqueueSchema = z.object({
  url: z.string().trim().url().max(4096),
  kind: z.enum(['video', 'audio']),
  formatId: z.string().min(1).max(100),
  includeSubtitles: z.boolean().optional()
})
const enqueueBatchSchema = z.array(enqueueSchema).min(1).max(50)
const settingsSchema = z.object({
  downloadDirectory: z.string().min(1).max(2048),
  maxConcurrent: z.number().int().min(1).max(4),
  defaultKind: z.enum(['video', 'audio']),
  autoUpdateTools: z.boolean().default(true),
  minimizeToTray: z.boolean().default(false),
  notificationsEnabled: z.boolean().default(true),
  launchAtStartup: z.boolean().default(false),
  cookiesBrowser: z.enum(['none', 'chrome', 'edge', 'brave', 'firefox']).default('none'),
  speedLimit: z.enum(['', '1M', '2M', '5M', '10M']).default('')
})

function registerIpc() {
  const guard = (event: Electron.IpcMainInvokeEvent) => {
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Application window is unavailable.')
    assertTrustedSender(event, mainWindow.webContents, RENDERER_HTML_PATH)
  }
  ipcMain.handle('media:analyze', async (event, input) => { guard(event); return service.analyze(analyzeSchema.parse(input).url) })
  ipcMain.handle('download:enqueue', (event, input) => { guard(event); return service.enqueue(enqueueSchema.parse(input)) })
  ipcMain.handle('download:enqueue-batch', (event, input) => { guard(event); return service.enqueueBatch(enqueueBatchSchema.parse(input)) })
  ipcMain.handle('download:cancel', (event, id) => { guard(event); service.cancel(z.string().uuid().parse(id)) })
  ipcMain.handle('download:cancel-all', event => { guard(event); service.cancelAll() })
  ipcMain.handle('download:pause', (event, id) => { guard(event); service.pause(z.string().uuid().parse(id)) })
  ipcMain.handle('download:resume', (event, id) => { guard(event); service.resume(z.string().uuid().parse(id)) })
  ipcMain.handle('download:pause-all', event => { guard(event); service.pauseAll() })
  ipcMain.handle('download:resume-all', event => { guard(event); service.resumeAll() })
  ipcMain.handle('download:clear-completed', event => { guard(event); service.clearCompleted() })
  ipcMain.handle('download:remove', (event, id) => { guard(event); service.removeTask(z.string().uuid().parse(id)) })
  ipcMain.handle('download:clear-history', event => { guard(event); service.clearHistory() })
  ipcMain.handle('download:tasks', event => { guard(event); return service.getTasks() })
  ipcMain.handle('clipboard:read', event => { guard(event); return clipboard.readText() })
  ipcMain.handle('settings:get', event => { guard(event); return service.getSettings() })
  ipcMain.handle('settings:save', (event, input) => {
    guard(event)
    const saved = service.saveSettings(settingsSchema.parse(input))
    if (app.isPackaged) {
      try { app.setLoginItemSettings({ openAtLogin: saved.launchAtStartup }) } catch {}
    }
    return saved
  })
  ipcMain.handle('dialog:choose-directory', async event => {
    guard(event)
    if (!mainWindow || mainWindow.isDestroyed()) return null
    const result = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] })
    return result.canceled ? null : result.filePaths[0]
  })
  ipcMain.handle('downloads:open', async event => {
    guard(event)
    const dir = assertSafeDirectoryPath(service.getSettings().downloadDirectory)
    const openError = await shell.openPath(dir)
    if (openError) throw new Error(openError)
  })
  ipcMain.handle('support:open', async (event, target) => {
    guard(event)
    const parsed = z.enum(['facebook', 'telegram']).parse(target)
    const url = parsed === 'facebook' ? 'https://web.facebook.com/nhemchan88' : 'https://t.me/nhemchan'
    await shell.openExternal(url)
  })
  ipcMain.handle('file:reveal', async (event, filePath) => {
    guard(event)
    const parsedPath = z.string().min(1).max(4096).parse(filePath)
    const safePath = assertSafeRevealPath(parsedPath, service.getSettings().downloadDirectory, service.getKnownFilePaths())
    shell.showItemInFolder(safePath)
  })
  ipcMain.handle('file:open', async (event, filePath) => {
    guard(event)
    const parsedPath = z.string().min(1).max(4096).parse(filePath)
    const safePath = assertSafeMediaFilePath(parsedPath, service.getSettings().downloadDirectory, service.getKnownFilePaths())
    const openError = await shell.openPath(safePath)
    if (openError) throw new Error(openError)
  })
  ipcMain.handle('tools:status', async event => { guard(event); return updater.getStatus() })
  ipcMain.handle('tools:check', async event => { guard(event); return updater.checkForUpdates() })
  ipcMain.handle('tools:update', async (event, toolId) => {
    guard(event)
    return updater.updateTools(z.enum(['yt-dlp', 'ffmpeg']).optional().parse(toolId))
  })
  ipcMain.handle('app:update-status-get', event => { guard(event); return appUpdater.getStatus() })
  ipcMain.handle('app:check-update', async event => { guard(event); return appUpdater.checkForUpdates() })
  ipcMain.handle('app:install-update', event => { guard(event); appUpdater.installUpdate() })
}

const gotInstanceLock = app.requestSingleInstanceLock()
if (!gotInstanceLock) {
  app.quit()
} else {
  app.on('second-instance', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return
    if (!mainWindow.isVisible()) mainWindow.show()
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID)
    Menu.setApplicationMenu(null)
    session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    const appIcon = resolveAppIcon()
    service = new DownloaderService(
      () => mainWindow,
      task => {
        if (!Notification.isSupported() || !service.getSettings().notificationsEnabled) return
        if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) return
        const note = new Notification({
          title: 'Download complete',
          body: `${task.title} (${task.kind === 'audio' ? 'MP3' : 'MP4'})`,
          icon: appIcon
        })
        note.on('click', () => {
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (!mainWindow.isVisible()) mainWindow.show()
            if (mainWindow.isMinimized()) mainWindow.restore()
            mainWindow.focus()
          }
          if (task.filePath) {
            try {
              const safePath = assertSafeRevealPath(task.filePath, service.getSettings().downloadDirectory, service.getKnownFilePaths())
              shell.showItemInFolder(safePath)
            } catch {}
          }
        })
        note.show()
      }
    )
    updater = new ToolUpdateService(() => mainWindow, () => service.hasBusyProcesses())
    appUpdater = new AppUpdateService(() => mainWindow, () => service.hasBusyProcesses())
    registerIpc(); createWindow()

    if (appIcon) {
      tray = new Tray(appIcon.resize({ width: 16, height: 16 }))
      tray.setToolTip('Downloader')
      const showApp = () => {
        if (!mainWindow || mainWindow.isDestroyed()) createWindow()
        else {
          if (!mainWindow.isVisible()) mainWindow.show()
          if (mainWindow.isMinimized()) mainWindow.restore()
          mainWindow.focus()
        }
      }
      tray.on('click', showApp)
      tray.setContextMenu(Menu.buildFromTemplate([
        { label: 'Open Downloader', click: showApp },
        {
          label: 'Open downloads folder',
          click: () => {
            try { void shell.openPath(assertSafeDirectoryPath(service.getSettings().downloadDirectory)) } catch {}
          }
        },
        { type: 'separator' },
        { label: 'Quit', click: () => { isQuitting = true; app.quit() } }
      ]))
    }

    setTimeout(() => {
      const autoUpdate = service.getSettings().autoUpdateTools
      void updater.runStartupCheck(autoUpdate)
      void appUpdater.runStartupCheck(autoUpdate)
    }, 2500)
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })
}
app.on('before-quit', () => {
  isQuitting = true
  service?.shutdown()
  tray?.destroy()
  tray = null
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin' && !service?.getSettings().minimizeToTray) app.quit() })
