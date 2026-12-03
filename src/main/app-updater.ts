import { app, BrowserWindow } from 'electron'
import { autoUpdater } from 'electron-updater'
import type { AppUpdateInfo } from '../shared/contracts'

export class AppUpdateService {
  private state: AppUpdateInfo = {
    currentVersion: app.getVersion(),
    availableVersion: null,
    status: app.isPackaged ? 'idle' : 'dev-mode',
    progress: 0,
    error: null
  }
  private activeCheck: Promise<AppUpdateInfo> | null = null

  constructor(
    private getWindow: () => BrowserWindow | null,
    private hasBusyProcesses: () => boolean
  ) {
    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true

    autoUpdater.on('checking-for-update', () => {
      this.state = { ...this.state, status: 'checking', error: null }
      this.emit()
    })

    autoUpdater.on('update-available', info => {
      this.state = {
        ...this.state,
        availableVersion: info.version,
        status: 'downloading',
        progress: 0,
        error: null
      }
      this.emit()
    })

    autoUpdater.on('update-not-available', () => {
      this.state = {
        ...this.state,
        availableVersion: null,
        status: 'up-to-date',
        progress: 0,
        error: null
      }
      this.emit()
    })

    autoUpdater.on('download-progress', progressObj => {
      this.state = {
        ...this.state,
        status: 'downloading',
        progress: Math.max(0, Math.min(100, progressObj.percent ?? 0))
      }
      this.emit()
    })

    autoUpdater.on('update-downloaded', info => {
      this.state = {
        ...this.state,
        availableVersion: info.version,
        status: 'downloaded',
        progress: 100,
        error: null
      }
      this.emit()
    })

    autoUpdater.on('error', err => {
      const msg = err instanceof Error ? err.message : 'App update check failed.'
      if (/no published versions/i.test(msg)) {
        this.state = { ...this.state, availableVersion: null, status: 'up-to-date', progress: 0, error: null }
      } else {
        this.state = { ...this.state, status: 'error', error: msg }
      }
      this.emit()
    })
  }

  private emit() {
    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('app:update-status', { ...this.state })
    }
  }

  getStatus(): AppUpdateInfo {
    return { ...this.state }
  }

  async checkForUpdates(): Promise<AppUpdateInfo> {
    if (!app.isPackaged) {
      this.state = {
        ...this.state,
        status: 'dev-mode',
        error: null
      }
      this.emit()
      return this.getStatus()
    }
    if (this.activeCheck) return this.activeCheck
    this.activeCheck = (async () => {
      try {
        await autoUpdater.checkForUpdates()
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not check for app updates.'
        if (/no published versions/i.test(msg)) {
          this.state = { ...this.state, availableVersion: null, status: 'up-to-date', progress: 0, error: null }
        } else {
          this.state = { ...this.state, status: 'error', error: msg }
        }
        this.emit()
      }
      return this.getStatus()
    })().finally(() => {
      this.activeCheck = null
    })
    return this.activeCheck
  }

  async runStartupCheck(enabled: boolean) {
    if (!enabled || !app.isPackaged) return
    try {
      await this.checkForUpdates()
    } catch {
      // background startup check is best-effort
    }
  }

  installUpdate() {
    if (!app.isPackaged || this.state.status !== 'downloaded') {
      throw new Error('No downloaded app update is ready to install.')
    }
    if (this.hasBusyProcesses()) {
      throw new Error('Finish or cancel active downloads before restarting to update.')
    }
    autoUpdater.quitAndInstall(false, true)
  }
}
