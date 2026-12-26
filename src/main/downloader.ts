import { app, BrowserWindow } from 'electron'
import { spawn, type ChildProcessByStdio } from 'node:child_process'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { extname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Readable } from 'node:stream'
import { z } from 'zod'
import type { AppSettings, DownloadTask, MediaFormat, MediaInfo, MediaKind, PlaylistEntry } from '../shared/contracts'
import { assertSafeDirectoryPath, isAllowedMediaUrl, sanitizeFilename } from './security'
import { ToolUpdateService } from './updater'
import { detectPlatform, friendlyYtDlpError, parseProgressLine, pickUniqueFilename, stripAnsi } from './yt-dlp-helpers'

const MAX_HISTORY = 300
const DEFAULT_SETTINGS: AppSettings = {
  downloadDirectory: join(homedir(), 'Downloads', 'Downloader'),
  maxConcurrent: 2,
  defaultKind: 'video',
  autoUpdateTools: true,
  minimizeToTray: false,
  notificationsEnabled: true,
  launchAtStartup: false,
  cookiesBrowser: 'none',
  speedLimit: ''
}

const persistedSettingsSchema = z.object({
  downloadDirectory: z.string().min(1).max(2048).optional(),
  maxConcurrent: z.number().int().min(1).max(4).optional(),
  defaultKind: z.enum(['video', 'audio']).optional(),
  autoUpdateTools: z.boolean().optional(),
  minimizeToTray: z.boolean().optional(),
  notificationsEnabled: z.boolean().optional(),
  launchAtStartup: z.boolean().optional(),
  cookiesBrowser: z.enum(['none', 'chrome', 'edge', 'brave', 'firefox']).optional(),
  speedLimit: z.enum(['', '1M', '2M', '5M', '10M']).optional()
})

const persistedTaskSchema = z.object({
  id: z.string().min(1),
  url: z.string().min(1),
  title: z.string(),
  thumbnail: z.string().nullable(),
  platform: z.string(),
  kind: z.enum(['video', 'audio']),
  formatId: z.string(),
  includeSubtitles: z.boolean().optional(),
  status: z.enum(['queued', 'analyzing', 'downloading', 'paused', 'completed', 'failed', 'cancelled']),
  progress: z.number().min(0).max(100),
  speed: z.string(),
  eta: z.string(),
  downloadedBytes: z.number().min(0),
  totalBytes: z.number().min(0),
  filePath: z.string().nullable(),
  error: z.string().nullable(),
  createdAt: z.number()
})

type TaskInput = { url: string; kind: MediaKind; formatId: string; includeSubtitles?: boolean }
type SpawnedProcess = ChildProcessByStdio<null, Readable, Readable>
type RuntimeTask = { task: DownloadTask; child?: SpawnedProcess; cancelled?: boolean; paused?: boolean }

export class DownloaderService {
  private tasks = new Map<string, RuntimeTask>()
  private queue: string[] = []
  private settings: AppSettings = { ...DEFAULT_SETTINGS }
  private running = 0
  private activeAnalyses = 0
  private shuttingDown = false
  private finalizeLock: Promise<void> = Promise.resolve()
  private settingsPath = join(app.getPath('userData'), 'settings.json')
  private historyPath = join(app.getPath('userData'), 'history.json')
  private history: DownloadTask[] = []

  constructor(
    private getWindow: () => BrowserWindow | null,
    private onDownloadComplete?: (task: DownloadTask) => void
  ) {
    this.loadState()
    try {
      this.settings.downloadDirectory = assertSafeDirectoryPath(this.settings.downloadDirectory)
    } catch {
      this.settings.downloadDirectory = assertSafeDirectoryPath(DEFAULT_SETTINGS.downloadDirectory)
    }
  }

  private loadState() {
    try {
      const raw = JSON.parse(readFileSync(this.settingsPath, 'utf8'))
      const parsed = persistedSettingsSchema.safeParse(raw)
      if (parsed.success) {
        const dir = parsed.data.downloadDirectory
          ? assertSafeDirectoryPath(parsed.data.downloadDirectory)
          : DEFAULT_SETTINGS.downloadDirectory
        this.settings = {
          downloadDirectory: dir,
          maxConcurrent: parsed.data.maxConcurrent ?? DEFAULT_SETTINGS.maxConcurrent,
          defaultKind: parsed.data.defaultKind ?? DEFAULT_SETTINGS.defaultKind,
          autoUpdateTools: parsed.data.autoUpdateTools ?? DEFAULT_SETTINGS.autoUpdateTools,
          minimizeToTray: parsed.data.minimizeToTray ?? DEFAULT_SETTINGS.minimizeToTray,
          notificationsEnabled: parsed.data.notificationsEnabled ?? DEFAULT_SETTINGS.notificationsEnabled,
          launchAtStartup: parsed.data.launchAtStartup ?? DEFAULT_SETTINGS.launchAtStartup
        }
      }
    } catch {
      this.settings = { ...DEFAULT_SETTINGS }
    }

    try {
      const rawHistory = JSON.parse(readFileSync(this.historyPath, 'utf8'))
      if (Array.isArray(rawHistory)) {
        this.history = rawHistory
          .map(item => persistedTaskSchema.safeParse(item))
          .filter((res): res is { success: true; data: DownloadTask } => res.success)
          .slice(0, MAX_HISTORY)
          .map(({ data }) => {
            if (data.status === 'queued' || data.status === 'analyzing' || data.status === 'downloading') {
              return { ...data, status: 'failed' as const, error: 'Interrupted by application restart.' }
            }
            return data
          })
      }
    } catch {
      this.history = []
    }
  }

  private persist() {
    this.history = this.history.slice(0, MAX_HISTORY)
    const userDataDir = app.getPath('userData')
    mkdirSync(userDataDir, { recursive: true })
    const writeAtomic = (target: string, data: unknown) => {
      const tmp = `${target}.${process.pid}.tmp`
      writeFileSync(tmp, JSON.stringify(data, null, 2))
      renameSync(tmp, target)
    }
    writeAtomic(this.settingsPath, this.settings)
    writeAtomic(this.historyPath, this.history)
  }

  getSettings(): AppSettings {
    return { ...this.settings }
  }

  saveSettings(next: AppSettings): AppSettings {
    const safeDir = assertSafeDirectoryPath(next.downloadDirectory)
    this.settings = {
      downloadDirectory: safeDir,
      maxConcurrent: Math.min(4, Math.max(1, Math.floor(next.maxConcurrent))),
      defaultKind: next.defaultKind,
      autoUpdateTools: Boolean(next.autoUpdateTools),
      minimizeToTray: Boolean(next.minimizeToTray),
      notificationsEnabled: Boolean(next.notificationsEnabled),
      launchAtStartup: Boolean(next.launchAtStartup)
    }
    this.persist()
    this.pump()
    return this.getSettings()
  }

  hasBusyProcesses(): boolean {
    return this.tasks.size > 0 || this.activeAnalyses > 0
  }

  private async withFinalizeLock<T>(fn: () => Promise<T>): Promise<T> {
    const prev = this.finalizeLock
    let release!: () => void
    this.finalizeLock = new Promise<void>(resolve => { release = resolve })
    await prev
    try {
      return await fn()
    } finally {
      release()
    }
  }

  getTasks(): DownloadTask[] {
    const merged = new Map<string, DownloadTask>()
    for (const task of this.history) merged.set(task.id, task)
    for (const runtime of this.tasks.values()) merged.set(runtime.task.id, runtime.task)
    return [...merged.values()].sort((a, b) => b.createdAt - a.createdAt)
  }

  getKnownFilePaths(): string[] {
    const paths: string[] = []
    for (const task of this.history) {
      if (task.filePath) paths.push(task.filePath)
    }
    for (const runtime of this.tasks.values()) {
      if (runtime.task.filePath) paths.push(runtime.task.filePath)
    }
    return paths
  }

  shutdown() {
    this.shuttingDown = true
    this.queue = []
    for (const runtime of this.tasks.values()) {
      runtime.cancelled = true
      if (runtime.child) {
        this.killChildTree(runtime.child)
        runtime.child = undefined
      }
    }
  }

  private killChildTree(child: SpawnedProcess) {
    if (process.platform === 'win32' && child.pid) {
      try {
        const killer = spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' })
        killer.on('error', () => {
          try { child.kill('SIGTERM') } catch {}
        })
        return
      } catch {
        // fallback below
      }
    }
    try {
      child.kill('SIGTERM')
    } catch {
      // process already exited
    }
  }

  private findBundledBinary(name: 'yt-dlp.exe' | 'ffmpeg.exe'): string | null {
    return ToolUpdateService.findBinary(name)?.command ?? null
  }

  private ytDlpBinary(): string {
    return this.findBundledBinary('yt-dlp.exe') ?? 'yt-dlp'
  }

  private emit(task: DownloadTask) {
    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('download:task-update', { ...task })
    }
  }

  async analyze(rawUrl: string, onChild?: (child: SpawnedProcess) => void): Promise<MediaInfo> {
    const parsedUrl = isAllowedMediaUrl(rawUrl)
    const url = parsedUrl.toString()
    const isPlaylistUrl = parsedUrl.pathname === '/playlist' && parsedUrl.searchParams.has('list')
    this.activeAnalyses++
    let result: string
    try {
      const cookieArgs = this.settings.cookiesBrowser && this.settings.cookiesBrowser !== 'none'
        ? ['--cookies-from-browser', this.settings.cookiesBrowser]
        : []
      const args = isPlaylistUrl
        ? ['--ignore-config', '--color', 'no_color', '--dump-single-json', '--flat-playlist', '--playlist-end', '50', '--no-warnings', '--skip-download', ...cookieArgs, '--', url]
        : ['--ignore-config', '--color', 'no_color', '--dump-single-json', '--no-warnings', '--no-playlist', '--skip-download', ...cookieArgs, '--', url]
      result = await this.runJson(this.ytDlpBinary(), args, 90_000, onChild)
    } finally {
      this.activeAnalyses = Math.max(0, this.activeAnalyses - 1)
    }
    const data = JSON.parse(result)

    if (data._type === 'playlist' && Array.isArray(data.entries)) {
      const playlistItems: PlaylistEntry[] = []
      for (const entry of data.entries) {
        if (!entry || typeof entry !== 'object') continue
        const rawEntryUrl = typeof entry.webpage_url === 'string'
          ? entry.webpage_url
          : typeof entry.url === 'string' && entry.url.startsWith('https://')
            ? entry.url
            : typeof entry.id === 'string'
              ? `https://www.youtube.com/watch?v=${entry.id}`
              : ''
        if (!rawEntryUrl) continue
        try {
          const safeEntryUrl = isAllowedMediaUrl(rawEntryUrl).toString()
          playlistItems.push({
            url: safeEntryUrl,
            title: String(entry.title ?? 'Untitled video'),
            duration: typeof entry.duration === 'number' ? entry.duration : null
          })
        } catch {
          // skip unsupported entry URL
        }
      }
      return {
        id: String(data.id ?? randomUUID()),
        title: String(data.title ?? 'Playlist'),
        thumbnail: typeof data.thumbnail === 'string' && data.thumbnail.startsWith('https://') ? data.thumbnail : null,
        duration: null,
        uploader: data.uploader ?? data.channel ?? null,
        platform: detectPlatform(url),
        formats: [],
        playlistItems
      }
    }

    const formats: MediaFormat[] = (data.formats ?? [])
      .filter((f: any) => (f.vcodec !== 'none' || f.acodec !== 'none') && f.ext !== 'mhtml' && f.protocol !== 'mhtml')
      .slice(-150)
      .map((f: any) => ({
        formatId: String(f.format_id),
        ext: String(f.ext ?? 'unknown'),
        resolution: f.resolution && f.resolution !== 'audio only' ? f.resolution : (f.height ? `${f.height}p` : 'Audio'),
        note: [
          f.format_note,
          f.vcodec !== 'none' && f.acodec === 'none' ? 'Video only' : '',
          f.acodec !== 'none' && f.vcodec === 'none' ? 'Audio only' : ''
        ].filter(Boolean).join(' · '),
        filesize: f.filesize ?? f.filesize_approx,
        hasAudio: f.acodec !== 'none',
        hasVideo: f.vcodec !== 'none'
      }))

    const hasSubtitles = Boolean(
      (data.subtitles && typeof data.subtitles === 'object' && Object.keys(data.subtitles).length > 0) ||
      (data.automatic_captions && typeof data.automatic_captions === 'object' && Object.keys(data.automatic_captions).length > 0)
    )

    return {
      id: String(data.id ?? randomUUID()),
      title: String(data.title ?? 'Untitled media'),
      thumbnail: typeof data.thumbnail === 'string' && data.thumbnail.startsWith('https://') ? data.thumbnail : null,
      duration: typeof data.duration === 'number' ? data.duration : null,
      uploader: data.uploader ?? data.channel ?? null,
      platform: detectPlatform(url),
      formats,
      hasSubtitles
    }
  }

  enqueue(input: TaskInput): DownloadTask {
    const url = isAllowedMediaUrl(input.url).toString()
    const formatId = input.kind === 'audio' ? 'bestaudio/best' : input.formatId
    if (input.kind === 'video' && !/^(best|[A-Za-z0-9][A-Za-z0-9_.-]{0,63}(?:\+bestaudio\/best)?)$/.test(formatId)) {
      throw new Error('Invalid media format selection.')
    }
    const task: DownloadTask = {
      id: randomUUID(),
      url,
      title: 'Preparing download…',
      thumbnail: null,
      platform: detectPlatform(url),
      kind: input.kind,
      formatId,
      includeSubtitles: Boolean(input.includeSubtitles && input.kind === 'video'),
      status: 'queued',
      progress: 0,
      speed: '',
      eta: '',
      downloadedBytes: 0,
      totalBytes: 0,
      filePath: null,
      error: null,
      createdAt: Date.now()
    }
    this.tasks.set(task.id, { task })
    this.queue.push(task.id)
    this.emit(task)
    this.pump()
    return { ...task }
  }

  enqueueBatch(inputs: TaskInput[]): DownloadTask[] {
    if (!inputs.length) throw new Error('No links provided.')
    if (inputs.length > 50) throw new Error('You can queue at most 50 links at once.')
    return inputs.map(item => this.enqueue(item))
  }

  cancel(id: string) {
    const runtime = this.tasks.get(id)
    if (!runtime || runtime.cancelled) return
    if (runtime.task.status === 'completed' || runtime.task.status === 'failed' || runtime.task.status === 'cancelled') return

    const wasQueued = runtime.task.status === 'queued'
    runtime.cancelled = true
    this.queue = this.queue.filter(x => x !== id)
    if (runtime.child) {
      const child = runtime.child
      runtime.child = undefined
      this.killChildTree(child)
    }

    runtime.task.status = 'cancelled'
    runtime.task.error = null
    this.emit(runtime.task)

    if (wasQueued) {
      this.recordHistory(runtime.task)
      this.tasks.delete(id)
      this.persist()
    }
  }

  cancelAll() {
    this.queue = []
    for (const id of [...this.tasks.keys()]) {
      this.cancel(id)
    }
  }

  pause(id: string) {
    const runtime = this.tasks.get(id)
    if (!runtime || runtime.cancelled || runtime.paused) return
    if (!['queued', 'analyzing', 'downloading'].includes(runtime.task.status)) return

    runtime.paused = true
    this.queue = this.queue.filter(x => x !== id)
    if (runtime.child) {
      const child = runtime.child
      runtime.child = undefined
      this.killChildTree(child)
    }
    runtime.task.status = 'paused'
    runtime.task.speed = ''
    runtime.task.eta = ''
    this.emit(runtime.task)
  }

  resume(id: string) {
    const runtime = this.tasks.get(id)
    if (runtime && (runtime.task.status === 'paused' || runtime.task.status === 'failed')) {
      runtime.paused = false
      runtime.cancelled = false
      runtime.task.status = 'queued'
      runtime.task.error = null
      if (!this.queue.includes(id)) this.queue.push(id)
      this.emit(runtime.task)
      this.pump()
      return
    }
    const fromHistory = this.history.find(item => item.id === id && (item.status === 'paused' || item.status === 'failed'))
    if (fromHistory) {
      const resumed: DownloadTask = { ...fromHistory, status: 'queued', error: null }
      this.history = this.history.filter(item => item.id !== id)
      this.tasks.set(id, { task: resumed })
      this.queue.push(id)
      this.emit(resumed)
      this.persist()
      this.pump()
    }
  }

  pauseAll() {
    for (const id of [...this.tasks.keys()]) {
      this.pause(id)
    }
  }

  resumeAll() {
    for (const [id, runtime] of this.tasks.entries()) {
      if (runtime.task.status === 'paused') this.resume(id)
    }
    for (const item of [...this.history]) {
      if (item.status === 'paused') this.resume(item.id)
    }
  }

  clearCompleted() {
    const before = this.history.length
    this.history = this.history.filter(item => item.status !== 'completed')
    if (this.history.length !== before) this.persist()
  }

  removeTask(id: string) {
    if (this.tasks.has(id)) return
    const before = this.history.length
    this.history = this.history.filter(item => item.id !== id)
    if (this.history.length !== before) this.persist()
  }

  clearHistory() {
    if (!this.history.length) return
    this.history = []
    this.persist()
  }

  private recordHistory(task: DownloadTask) {
    this.history = [{ ...task }, ...this.history.filter(item => item.id !== task.id)].slice(0, MAX_HISTORY)
  }

  private pump() {
    if (this.shuttingDown) return
    while (this.running < this.settings.maxConcurrent && this.queue.length) {
      const id = this.queue.shift()!
      const runtime = this.tasks.get(id)
      if (!runtime || runtime.cancelled || runtime.task.status !== 'queued') continue
      this.running++
      void this.execute(runtime)
    }
  }

  private async execute(runtime: RuntimeTask) {
    const task = runtime.task
    try {
      task.status = 'analyzing'
      this.emit(task)

      const info = await this.analyze(task.url, child => {
        if (runtime.cancelled) this.killChildTree(child)
        else runtime.child = child
      })
      runtime.child = undefined
      if (runtime.cancelled) return

      task.title = info.title
      task.thumbnail = info.thumbnail
      task.platform = info.platform

      const fs = await import('node:fs/promises')
      const downloadDir = assertSafeDirectoryPath(this.settings.downloadDirectory)
      const safeTitle = sanitizeFilename(info.title)
      const filePrefix = `${safeTitle} [${task.id.slice(0, 8)}]`
      const output = join(downloadDir, `${filePrefix}.%(ext)s`)

      const args = [
        '--ignore-config',
        '--color', 'no_color',
        '--no-warnings',
        '--no-playlist',
        '--continue',
        '--concurrent-fragments', '4',
        '--retries', '3',
        '--fragment-retries', '3',
        '--newline',
        '--progress',
        '--progress-template', 'download:FSR_PROGRESS:%(progress)j',
        '-o', output
      ]
      const ffmpegPath = this.findBundledBinary('ffmpeg.exe')
      if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath)
      if (this.settings.cookiesBrowser && this.settings.cookiesBrowser !== 'none') {
        args.push('--cookies-from-browser', this.settings.cookiesBrowser)
      }
      if (this.settings.speedLimit) {
        args.push('--limit-rate', this.settings.speedLimit)
      }
      if (task.kind === 'audio') args.push('-x', '--audio-format', 'mp3', '--audio-quality', '0')
      else {
        const formatSelector = task.formatId === 'best'
          ? 'bestvideo[ext=mp4][protocol=https]+bestaudio[ext=m4a][protocol=https]/bestvideo[ext=mp4]+bestaudio[ext=m4a]/bestvideo+bestaudio[ext=m4a]/bestvideo+bestaudio/best'
          : task.formatId.endsWith('+bestaudio/best')
            ? `${task.formatId.slice(0, -'+bestaudio/best'.length)}+bestaudio[ext=m4a]/${task.formatId}`
            : task.formatId
        args.push('-f', formatSelector, '--merge-output-format', 'mp4')
        if (task.includeSubtitles) {
          args.push('--write-subs', '--write-auto-subs', '--sub-langs', 'en.*,km', '--convert-subs', 'srt')
        }
      }
      args.push('--', task.url)

      task.status = 'downloading'
      this.emit(task)

      await new Promise<void>((resolve, reject) => {
        const child = spawn(this.ytDlpBinary(), args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
        if (runtime.cancelled) {
          this.killChildTree(child)
          resolve()
          return
        }
        runtime.child = child
        let stderr = ''
        let progressBuffer = ''
        child.stdout.on('data', (chunk: Buffer) => {
          progressBuffer += chunk.toString()
          const lines = progressBuffer.split(/\r?\n/)
          progressBuffer = lines.pop() ?? ''
          for (const line of lines) this.parseProgress(line, task)
        })
        child.stderr.on('data', (chunk: Buffer) => {
          stderr += chunk.toString()
          if (stderr.length > 8000) stderr = stderr.slice(-8000)
        })
        child.on('error', reject)
        child.on('close', code => {
          runtime.child = undefined
          if (runtime.cancelled) return resolve()
          if (code === 0) resolve()
          else reject(new Error(this.friendlyError(stderr, code)))
        })
      })

      if (runtime.cancelled) return

      task.status = 'completed'
      task.progress = 100
      task.speed = ''
      task.eta = ''
      task.filePath = await this.withFinalizeLock(async () => {
        const files = await fs.readdir(downloadDir)
        const shortIdTag = `[${task.id.slice(0, 8)}]`
        const finishedFiles = files.filter(f => !/\.(part|ytdl|temp)$/i.test(f))
        let candidates = finishedFiles.filter(f => f.startsWith(filePrefix)).sort()
        if (!candidates.length) candidates = finishedFiles.filter(f => f.includes(shortIdTag)).sort()
        const preferredExt = task.kind === 'audio' ? /\.mp3$/i : /\.mp4$/i
        const candidate = candidates.find(f => preferredExt.test(f)) ?? candidates.at(-1)
        if (!candidate) return null

        const tempFullPath = join(downloadDir, candidate)
        const cleanName = pickUniqueFilename(safeTitle, extname(candidate), files)
        const cleanFullPath = join(downloadDir, cleanName)
        const cleanBase = cleanName.slice(0, cleanName.length - extname(cleanName).length)

        // Rename any paired subtitle files (.srt) alongside the clean media filename
        for (const f of finishedFiles) {
          if (!f.startsWith(filePrefix) || f === candidate || !/\.srt$/i.test(f)) continue
          const suffix = f.slice(filePrefix.length)
          await fs.rename(join(downloadDir, f), join(downloadDir, `${cleanBase}${suffix}`)).catch(() => {})
        }

        try {
          await fs.rename(tempFullPath, cleanFullPath)
          return cleanFullPath
        } catch {
          return tempFullPath
        }
      })
      this.recordHistory(task)
      this.persist()
      this.onDownloadComplete?.({ ...task })
    } catch (error) {
      if (!runtime.cancelled && !runtime.paused) {
        task.status = 'failed'
        task.speed = ''
        task.eta = ''
        task.error = error instanceof Error ? error.message : 'Download failed.'
        this.recordHistory(task)
        this.persist()
      }
    } finally {
      if (runtime.paused && !runtime.cancelled) {
        task.status = 'paused'
        task.speed = ''
        task.eta = ''
        this.emit(task)
        this.running = Math.max(0, this.running - 1)
        this.pump()
        return
      }
      if (runtime.cancelled) {
        task.status = 'cancelled'
        task.speed = ''
        task.eta = ''
        task.error = null
        this.recordHistory(task)
        this.persist()
        try {
          const fs = await import('node:fs/promises')
          const dir = assertSafeDirectoryPath(this.settings.downloadDirectory)
          const shortIdTag = `[${task.id.slice(0, 8)}]`
          const files = await fs.readdir(dir)
          for (const f of files) {
            if (f.includes(shortIdTag) && /\.(part|ytdl|temp)$/i.test(f)) {
              await fs.unlink(join(dir, f)).catch(() => {})
            }
          }
        } catch {}
      }
      this.tasks.delete(task.id)
      this.emit(task)
      this.running = Math.max(0, this.running - 1)
      this.pump()
    }
  }

  private parseProgress(line: string, task: DownloadTask) {
    if (parseProgressLine(line, task)) this.emit(task)
  }

  private friendlyError(stderr: string, code: number | null) {
    return friendlyYtDlpError(stderr, code)
  }

  private runJson(command: string, args: string[], timeout: number, onChild?: (child: SpawnedProcess) => void) {
    return new Promise<string>((resolve, reject) => {
      const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      onChild?.(child)
      let stdout = ''
      let stderr = ''
      let settled = false
      const timer = setTimeout(() => {
        if (settled) return
        settled = true
        this.killChildTree(child)
        reject(new Error('Media analysis timed out.'))
      }, timeout)
      child.stdout.on('data', (b: Buffer) => {
        stdout += b.toString()
        if (stdout.length > 15_000_000) this.killChildTree(child)
      })
      child.stderr.on('data', (b: Buffer) => {
        stderr += b.toString()
        if (stderr.length > 5000) stderr = stderr.slice(-5000)
      })
      child.on('error', error => {
        clearTimeout(timer)
        if (settled) return
        settled = true
        reject(new Error(`Could not start yt-dlp. ${error.message}. Install yt-dlp or place yt-dlp.exe in resources/bin.`))
      })
      child.on('close', code => {
        clearTimeout(timer)
        if (settled) return
        settled = true
        if (code === 0 && stdout.trim()) resolve(stdout)
        else reject(new Error(stripAnsi(stderr).split(/\r?\n/).slice(-3).join(' ') || `yt-dlp exited with code ${code}.`))
      })
    })
  }
}
