import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, session, shell } from 'electron'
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
let service: DownloaderService
let updater: ToolUpdateService
let appUpdater: AppUpdateService

function resolveAppIcon() {
  const candidates = [
    join(process.resourcesPath, 'icons', 'Downloader FSR.png'),
    join(__dirname, '../../resources/assets/icons/Downloader FSR.png'),
    join(app.getAppPath(), 'resources', 'assets', 'icons', 'Downloader FSR.png')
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
    title: 'Downloader FSR', backgroundColor: '#f4f6fb', icon,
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
const enqueueSchema = z.object({ url: z.string().trim().url().max(4096), kind: z.enum(['video', 'audio']), formatId: z.string().min(1).max(100) })
const settingsSchema = z.object({
  downloadDirectory: z.string().min(1).max(2048),
  maxConcurrent: z.number().int().min(1).max(4),
  defaultKind: z.enum(['video', 'audio']),
  autoUpdateTools: z.boolean().default(true)
})

function registerIpc() {
  const guard = (event: Electron.IpcMainInvokeEvent) => {
    if (!mainWindow || mainWindow.isDestroyed()) throw new Error('Application window is unavailable.')
    assertTrustedSender(event, mainWindow.webContents, RENDERER_HTML_PATH)
  }
  ipcMain.handle('media:analyze', async (event, input) => { guard(event); return service.analyze(analyzeSchema.parse(input).url) })
  ipcMain.handle('download:enqueue', (event, input) => { guard(event); return service.enqueue(enqueueSchema.parse(input)) })
  ipcMain.handle('download:cancel', (event, id) => { guard(event); service.cancel(z.string().uuid().parse(id)) })
  ipcMain.handle('download:remove', (event, id) => { guard(event); service.removeTask(z.string().uuid().parse(id)) })
  ipcMain.handle('download:clear-history', event => { guard(event); service.clearHistory() })
  ipcMain.handle('download:tasks', event => { guard(event); return service.getTasks() })
  ipcMain.handle('settings:get', event => { guard(event); return service.getSettings() })
  ipcMain.handle('settings:save', (event, input) => { guard(event); return service.saveSettings(settingsSchema.parse(input)) })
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
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    app.setAppUserModelId(APP_ID)
    Menu.setApplicationMenu(null)
    session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
    session.defaultSession.setPermissionCheckHandler(() => false)
    service = new DownloaderService(() => mainWindow)
    updater = new ToolUpdateService(() => mainWindow, () => service.hasBusyProcesses())
    appUpdater = new AppUpdateService(() => mainWindow, () => service.hasBusyProcesses())
    registerIpc(); createWindow()
    setTimeout(() => {
      const autoUpdate = service.getSettings().autoUpdateTools
      void updater.runStartupCheck(autoUpdate)
      void appUpdater.runStartupCheck(autoUpdate)
    }, 2500)
    app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow() })
  })
}
app.on('before-quit', () => { service?.shutdown() })
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
