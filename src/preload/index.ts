import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, AppSettings, AppUpdateInfo, DownloadTask, MediaKind, SupportLinkTarget, ToolId, ToolUpdateSnapshot } from '../shared/contracts'

const api: AppApi = {
  analyze: url => ipcRenderer.invoke('media:analyze', { url }),
  enqueue: (input: { url: string; kind: MediaKind; formatId: string; includeSubtitles?: boolean }) => ipcRenderer.invoke('download:enqueue', input),
  enqueueBatch: inputs => ipcRenderer.invoke('download:enqueue-batch', inputs),
  cancel: taskId => ipcRenderer.invoke('download:cancel', taskId),
  cancelAll: () => ipcRenderer.invoke('download:cancel-all'),
  pause: taskId => ipcRenderer.invoke('download:pause', taskId),
  resume: taskId => ipcRenderer.invoke('download:resume', taskId),
  pauseAll: () => ipcRenderer.invoke('download:pause-all'),
  resumeAll: () => ipcRenderer.invoke('download:resume-all'),
  clearCompleted: () => ipcRenderer.invoke('download:clear-completed'),
  removeTask: taskId => ipcRenderer.invoke('download:remove', taskId),
  clearHistory: () => ipcRenderer.invoke('download:clear-history'),
  getTasks: () => ipcRenderer.invoke('download:tasks'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseDirectory: () => ipcRenderer.invoke('dialog:choose-directory'),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
  openDownloads: () => ipcRenderer.invoke('downloads:open'),
  openSupportLink: (target: SupportLinkTarget) => ipcRenderer.invoke('support:open', target),
  readClipboardText: () => ipcRenderer.invoke('clipboard:read'),
  openFile: filePath => ipcRenderer.invoke('file:open', filePath),
  revealFile: filePath => ipcRenderer.invoke('file:reveal', filePath),
  getToolStatus: () => ipcRenderer.invoke('tools:status'),
  checkToolUpdates: () => ipcRenderer.invoke('tools:check'),
  updateTools: (toolId?: ToolId) => ipcRenderer.invoke('tools:update', toolId),
  getAppUpdateStatus: () => ipcRenderer.invoke('app:update-status-get'),
  checkAppUpdate: () => ipcRenderer.invoke('app:check-update'),
  installAppUpdate: () => ipcRenderer.invoke('app:install-update'),
  onTaskUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, task: DownloadTask) => callback(task)
    ipcRenderer.on('download:task-update', listener)
    return () => ipcRenderer.removeListener('download:task-update', listener)
  },
  onToolUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: ToolUpdateSnapshot) => callback(snapshot)
    ipcRenderer.on('tools:update-status', listener)
    return () => ipcRenderer.removeListener('tools:update-status', listener)
  },
  onAppUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, info: AppUpdateInfo) => callback(info)
    ipcRenderer.on('app:update-status', listener)
    return () => ipcRenderer.removeListener('app:update-status', listener)
  }
}
contextBridge.exposeInMainWorld('fsr', api)
