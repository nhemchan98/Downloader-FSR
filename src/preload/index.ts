import { contextBridge, ipcRenderer } from 'electron'
import type { AppApi, AppSettings, DownloadTask, MediaKind, ToolId, ToolUpdateSnapshot } from '../shared/contracts'

const api: AppApi = {
  analyze: url => ipcRenderer.invoke('media:analyze', { url }),
  enqueue: (input: { url: string; kind: MediaKind; formatId: string }) => ipcRenderer.invoke('download:enqueue', input),
  cancel: taskId => ipcRenderer.invoke('download:cancel', taskId),
  removeTask: taskId => ipcRenderer.invoke('download:remove', taskId),
  clearHistory: () => ipcRenderer.invoke('download:clear-history'),
  getTasks: () => ipcRenderer.invoke('download:tasks'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  chooseDirectory: () => ipcRenderer.invoke('dialog:choose-directory'),
  saveSettings: (settings: AppSettings) => ipcRenderer.invoke('settings:save', settings),
  openDownloads: () => ipcRenderer.invoke('downloads:open'),
  openFile: filePath => ipcRenderer.invoke('file:open', filePath),
  revealFile: filePath => ipcRenderer.invoke('file:reveal', filePath),
  getToolStatus: () => ipcRenderer.invoke('tools:status'),
  checkToolUpdates: () => ipcRenderer.invoke('tools:check'),
  updateTools: (toolId?: ToolId) => ipcRenderer.invoke('tools:update', toolId),
  onTaskUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, task: DownloadTask) => callback(task)
    ipcRenderer.on('download:task-update', listener)
    return () => ipcRenderer.removeListener('download:task-update', listener)
  },
  onToolUpdate: callback => {
    const listener = (_event: Electron.IpcRendererEvent, snapshot: ToolUpdateSnapshot) => callback(snapshot)
    ipcRenderer.on('tools:update-status', listener)
    return () => ipcRenderer.removeListener('tools:update-status', listener)
  }
}
contextBridge.exposeInMainWorld('fsr', api)
