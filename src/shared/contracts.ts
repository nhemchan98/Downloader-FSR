export type MediaKind = 'video' | 'audio'
export type SupportLinkTarget = 'facebook' | 'telegram'
export type DownloadStatus = 'queued' | 'analyzing' | 'downloading' | 'paused' | 'completed' | 'failed' | 'cancelled'
export interface MediaFormat { formatId: string; ext: string; resolution: string; note: string; filesize?: number; hasAudio: boolean; hasVideo: boolean }
export interface PlaylistEntry { url: string; title: string; duration: number | null }
export interface MediaInfo {
  id: string
  title: string
  thumbnail: string | null
  duration: number | null
  uploader: string | null
  platform: string
  formats: MediaFormat[]
  hasSubtitles?: boolean
  playlistItems?: PlaylistEntry[]
}
export interface DownloadTask {
  id: string; url: string; title: string; thumbnail: string | null; platform: string; kind: MediaKind; formatId: string;
  includeSubtitles?: boolean;
  status: DownloadStatus; progress: number; speed: string; eta: string; downloadedBytes: number; totalBytes: number;
  filePath: string | null; error: string | null; createdAt: number
}
export type CookiesBrowser = 'none' | 'chrome' | 'edge' | 'brave' | 'firefox'
export interface AppSettings {
  downloadDirectory: string
  maxConcurrent: number
  defaultKind: MediaKind
  autoUpdateTools: boolean
  minimizeToTray: boolean
  notificationsEnabled: boolean
  launchAtStartup: boolean
  cookiesBrowser?: CookiesBrowser
  speedLimit?: string
}
export type ToolId = 'yt-dlp' | 'ffmpeg'
export type ToolSource = 'userData' | 'bundled' | 'path' | 'missing'
export type ToolUpdateState = 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'updating' | 'updated' | 'error'
export interface ToolInfo {
  id: ToolId
  name: string
  installedVersion: string | null
  latestVersion: string | null
  source: ToolSource
  status: ToolUpdateState
  progress: number
  updateAvailable: boolean
  error: string | null
}
export interface ToolUpdateSnapshot {
  checking: boolean
  updating: boolean
  lastCheckedAt: number | null
  tools: Record<ToolId, ToolInfo>
}
export type AppUpdateState = 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'up-to-date' | 'error' | 'dev-mode'
export interface AppUpdateInfo {
  currentVersion: string
  availableVersion: string | null
  status: AppUpdateState
  progress: number
  error: string | null
}
export interface AppApi {
  analyze(url: string): Promise<MediaInfo>
  enqueue(input: { url: string; kind: MediaKind; formatId: string; includeSubtitles?: boolean }): Promise<DownloadTask>
  enqueueBatch(inputs: Array<{ url: string; kind: MediaKind; formatId: string; includeSubtitles?: boolean }>): Promise<DownloadTask[]>
  cancel(taskId: string): Promise<void>
  cancelAll(): Promise<void>
  pause(taskId: string): Promise<void>
  resume(taskId: string): Promise<void>
  pauseAll(): Promise<void>
  resumeAll(): Promise<void>
  clearCompleted(): Promise<void>
  removeTask(taskId: string): Promise<void>
  clearHistory(): Promise<void>
  getTasks(): Promise<DownloadTask[]>
  getSettings(): Promise<AppSettings>
  chooseDirectory(): Promise<string | null>
  saveSettings(settings: AppSettings): Promise<AppSettings>
  openDownloads(): Promise<void>
  openSupportLink(target: SupportLinkTarget): Promise<void>
  readClipboardText(): Promise<string>
  openFile(filePath: string): Promise<void>
  revealFile(filePath: string): Promise<void>
  getToolStatus(): Promise<ToolUpdateSnapshot>
  checkToolUpdates(): Promise<ToolUpdateSnapshot>
  updateTools(toolId?: ToolId): Promise<ToolUpdateSnapshot>
  getAppUpdateStatus(): Promise<AppUpdateInfo>
  checkAppUpdate(): Promise<AppUpdateInfo>
  installAppUpdate(): Promise<void>
  onTaskUpdate(callback: (task: DownloadTask) => void): () => void
  onToolUpdate(callback: (snapshot: ToolUpdateSnapshot) => void): () => void
  onAppUpdate(callback: (info: AppUpdateInfo) => void): () => void
}
