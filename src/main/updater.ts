import { app, BrowserWindow } from 'electron'
import { spawn } from 'node:child_process'
import { createHash, timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ToolId, ToolInfo, ToolSource, ToolUpdateSnapshot } from '../shared/contracts'
import {
  compareVersions,
  extractFileFromZipBuffer,
  isAllowedUpdateUrl,
  parseFfmpegVersion,
  parseSingleSha256,
  parseYtDlpSha256Sums
} from './updater-helpers'

const YT_DLP_API_URL = 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest'
const YT_DLP_LATEST_BASE = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download'
const FFMPEG_API_URL = 'https://api.github.com/repos/GyanD/codexffmpeg/releases/latest'
const FFMPEG_VERSION_URL = 'https://www.gyan.dev/ffmpeg/builds/release-version'
const FFMPEG_ZIP_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
const FFMPEG_SHA_URL = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip.sha256'

const MAX_META_BYTES = 2 * 1024 * 1024
const MAX_ARCHIVE_BYTES = 180 * 1024 * 1024

interface ResolvedBinary {
  command: string
  source: ToolSource
}

interface RemoteYtDlpInfo {
  version: string
  exeUrl: string
  sumsUrl: string
}

interface RemoteFfmpegInfo {
  version: string
  zipUrl: string
  sha256: string | null
}

export class ToolUpdateService {
  private snapshot: ToolUpdateSnapshot = {
    checking: false,
    updating: false,
    lastCheckedAt: null,
    tools: {
      'yt-dlp': {
        id: 'yt-dlp',
        name: 'yt-dlp',
        installedVersion: null,
        latestVersion: null,
        source: 'missing',
        status: 'idle',
        progress: 0,
        updateAvailable: false,
        error: null
      },
      ffmpeg: {
        id: 'ffmpeg',
        name: 'FFmpeg',
        installedVersion: null,
        latestVersion: null,
        source: 'missing',
        status: 'idle',
        progress: 0,
        updateAvailable: false,
        error: null
      }
    }
  }

  private remoteYtDlp: RemoteYtDlpInfo | null = null
  private remoteFfmpeg: RemoteFfmpegInfo | null = null
  private activeCheck: Promise<ToolUpdateSnapshot> | null = null
  private activeUpdate: Promise<ToolUpdateSnapshot> | null = null

  constructor(
    private getWindow: () => BrowserWindow | null,
    private hasBusyProcesses: () => boolean
  ) {}

  static userBinDir(): string {
    return join(app.getPath('userData'), 'bin')
  }

  static findBinary(name: 'yt-dlp.exe' | 'ffmpeg.exe'): ResolvedBinary | null {
    const candidates: Array<{ path: string; source: ToolSource }> = [
      { path: join(ToolUpdateService.userBinDir(), name), source: 'userData' },
      { path: join(process.resourcesPath, 'bin', name), source: 'bundled' },
      { path: join(app.getAppPath(), 'resources', 'bin', name), source: 'bundled' }
    ]
    for (const candidate of candidates) {
      try {
        if (existsSync(candidate.path) && statSync(candidate.path).isFile()) {
          return { command: candidate.path, source: candidate.source }
        }
      } catch {
        // ignore inaccessible candidate
      }
    }
    return null
  }

  private emit() {
    const win = this.getWindow()
    if (win && !win.isDestroyed()) {
      win.webContents.send('tools:update-status', this.cloneSnapshot())
    }
  }

  private cloneSnapshot(): ToolUpdateSnapshot {
    return {
      ...this.snapshot,
      tools: {
        'yt-dlp': { ...this.snapshot.tools['yt-dlp'] },
        ffmpeg: { ...this.snapshot.tools.ffmpeg }
      }
    }
  }

  async getStatus(): Promise<ToolUpdateSnapshot> {
    await this.refreshLocalVersions()
    return this.cloneSnapshot()
  }

  private async refreshLocalVersions() {
    await Promise.all([this.refreshSingleLocal('yt-dlp'), this.refreshSingleLocal('ffmpeg')])
  }

  private async refreshSingleLocal(tool: ToolId) {
    const exeName = tool === 'yt-dlp' ? 'yt-dlp.exe' : 'ffmpeg.exe'
    const fallbackCmd = tool === 'yt-dlp' ? 'yt-dlp' : 'ffmpeg'
    const resolved = ToolUpdateService.findBinary(exeName)
    const command = resolved?.command ?? fallbackCmd
    const version = await this.probeVersion(tool, command)
    const info = this.snapshot.tools[tool]
    info.installedVersion = version
    info.source = resolved ? resolved.source : version ? 'path' : 'missing'
    this.recomputeAvailability(info)
  }

  private recomputeAvailability(info: ToolInfo) {
    if (!info.latestVersion) {
      info.updateAvailable = false
      return
    }
    if (!info.installedVersion) {
      info.updateAvailable = true
      return
    }
    info.updateAvailable = compareVersions(info.installedVersion, info.latestVersion) < 0
  }

  private probeVersion(tool: ToolId, command: string): Promise<string | null> {
    const args = tool === 'yt-dlp' ? ['--ignore-config', '--version'] : ['-version']
    return new Promise(resolve => {
      let stdout = ''
      let settled = false
      const done = (value: string | null) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      const child = spawn(command, args, { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] })
      const timer = setTimeout(() => {
        try { child.kill('SIGTERM') } catch {}
        done(null)
      }, 8000)
      child.stdout.on('data', (chunk: Buffer) => {
        if (stdout.length < 4096) stdout += chunk.toString()
      })
      child.on('error', () => done(null))
      child.on('close', code => {
        if (code !== 0) return done(null)
        if (tool === 'yt-dlp') {
          const line = stdout.trim().split(/\r?\n/, 1)[0]?.trim()
          done(line || null)
        } else {
          done(parseFfmpegVersion(stdout))
        }
      })
    })
  }

  async checkForUpdates(): Promise<ToolUpdateSnapshot> {
    if (this.activeCheck) return this.activeCheck
    this.activeCheck = this.runCheck().finally(() => {
      this.activeCheck = null
    })
    return this.activeCheck
  }

  private async runCheck(): Promise<ToolUpdateSnapshot> {
    this.snapshot.checking = true
    for (const id of ['yt-dlp', 'ffmpeg'] as const) {
      if (this.snapshot.tools[id].status !== 'updating') {
        this.snapshot.tools[id].status = 'checking'
        this.snapshot.tools[id].error = null
      }
    }
    this.emit()

    await this.refreshLocalVersions()
    await Promise.all([this.checkYtDlp(), this.checkFfmpeg()])

    this.snapshot.checking = false
    this.snapshot.lastCheckedAt = Date.now()
    this.emit()
    return this.cloneSnapshot()
  }

  private async checkYtDlp() {
    const info = this.snapshot.tools['yt-dlp']
    try {
      const raw = await this.fetchBuffer(
        YT_DLP_API_URL,
        'yt-dlp',
        { Accept: 'application/vnd.github+json' },
        MAX_META_BYTES,
        15_000
      )
      const data = JSON.parse(raw.toString('utf8')) as {
        tag_name?: string
        assets?: Array<{ name?: string; browser_download_url?: string }>
      }
      const version = String(data.tag_name ?? '').trim().replace(/^v/i, '')
      if (!/^[A-Za-z0-9._-]+$/.test(version)) throw new Error('Could not read latest yt-dlp version.')

      const exeAsset = data.assets?.find(a => a.name === 'yt-dlp.exe')?.browser_download_url
      const sumsAsset = data.assets?.find(a => a.name === 'SHA2-256SUMS' || a.name === 'SHA256SUMS')?.browser_download_url
      const expectedReleasePrefix = 'https://github.com/yt-dlp/yt-dlp/releases/download/'
      const exeUrl = exeAsset && exeAsset.startsWith(expectedReleasePrefix) && isAllowedUpdateUrl(exeAsset, 'yt-dlp')
        ? exeAsset
        : `${YT_DLP_LATEST_BASE}/yt-dlp.exe`
      const sumsUrl = sumsAsset && sumsAsset.startsWith(expectedReleasePrefix) && isAllowedUpdateUrl(sumsAsset, 'yt-dlp')
        ? sumsAsset
        : `${YT_DLP_LATEST_BASE}/SHA2-256SUMS`

      this.remoteYtDlp = { version, exeUrl, sumsUrl }
      info.latestVersion = version
      this.recomputeAvailability(info)
      info.status = info.updateAvailable ? 'update-available' : 'up-to-date'
      info.error = null
    } catch (apiError) {
      try {
        const version = await this.resolveLatestTagFromRedirect('https://github.com/yt-dlp/yt-dlp/releases/latest', 'yt-dlp')
        this.remoteYtDlp = {
          version,
          exeUrl: `${YT_DLP_LATEST_BASE}/yt-dlp.exe`,
          sumsUrl: `${YT_DLP_LATEST_BASE}/SHA2-256SUMS`
        }
        info.latestVersion = version
        this.recomputeAvailability(info)
        info.status = info.updateAvailable ? 'update-available' : 'up-to-date'
        info.error = null
      } catch {
        info.status = 'error'
        info.error = apiError instanceof Error ? apiError.message : 'Failed to check yt-dlp updates.'
      }
    }
  }

  private async checkFfmpeg() {
    const info = this.snapshot.tools.ffmpeg
    try {
      const raw = await this.fetchBuffer(
        FFMPEG_API_URL,
        'ffmpeg',
        { Accept: 'application/vnd.github+json' },
        MAX_META_BYTES,
        15_000
      )
      const data = JSON.parse(raw.toString('utf8')) as {
        tag_name?: string
        assets?: Array<{ name?: string; browser_download_url?: string; digest?: string }>
      }
      const version = String(data.tag_name ?? '').trim().replace(/^v/i, '')
      if (!/^\d+(?:\.\d+){1,3}$/.test(version)) {
        throw new Error('Unexpected FFmpeg version format from GitHub.')
      }

      const zipAsset = data.assets?.find(a => /^ffmpeg-.*-essentials_build\.zip$/i.test(a.name ?? ''))
      const expectedPrefix = 'https://github.com/GyanD/codexffmpeg/releases/download/'
      const zipUrl =
        zipAsset?.browser_download_url &&
        zipAsset.browser_download_url.startsWith(expectedPrefix) &&
        isAllowedUpdateUrl(zipAsset.browser_download_url, 'ffmpeg')
          ? zipAsset.browser_download_url
          : FFMPEG_ZIP_URL

      const digestMatch = zipAsset?.digest?.match(/^sha256:([a-fA-F0-9]{64})$/)
      const sha256 = digestMatch ? digestMatch[1].toLowerCase() : null

      this.remoteFfmpeg = { version, zipUrl, sha256 }
      info.latestVersion = version
      this.recomputeAvailability(info)
      info.status = info.updateAvailable ? 'update-available' : 'up-to-date'
      info.error = null
    } catch {
      try {
        const version = await this.resolveLatestTagFromRedirect('https://github.com/GyanD/codexffmpeg/releases/latest', 'ffmpeg')
        if (!/^\d+(?:\.\d+){1,3}$/.test(version)) throw new Error('Unexpected FFmpeg release tag.')
        this.remoteFfmpeg = {
          version,
          zipUrl: `https://github.com/GyanD/codexffmpeg/releases/download/${version}/ffmpeg-${version}-essentials_build.zip`,
          sha256: null
        }
        info.latestVersion = version
        this.recomputeAvailability(info)
        info.status = info.updateAvailable ? 'update-available' : 'up-to-date'
        info.error = null
      } catch {
        try {
          const raw = await this.fetchBuffer(FFMPEG_VERSION_URL, 'ffmpeg', {}, MAX_META_BYTES, 15_000)
          const version = raw.toString('utf8').trim()
          if (!/^\d+(?:\.\d+){1,3}$/.test(version)) {
            throw new Error('Unexpected version format from gyan.dev.')
          }
          this.remoteFfmpeg = { version, zipUrl: FFMPEG_ZIP_URL, sha256: null }
          info.latestVersion = version
          this.recomputeAvailability(info)
          info.status = info.updateAvailable ? 'update-available' : 'up-to-date'
          info.error = null
        } catch (error) {
          info.status = 'error'
          info.error = error instanceof Error ? error.message : 'Failed to check FFmpeg updates.'
        }
      }
    }
  }

  private async resolveLatestTagFromRedirect(latestUrl: string, tool: ToolId): Promise<string> {
    if (!isAllowedUpdateUrl(latestUrl, tool)) throw new Error('Untrusted release URL.')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12_000)
    try {
      const res = await fetch(latestUrl, {
        method: 'HEAD',
        redirect: 'manual',
        signal: controller.signal,
        headers: { 'User-Agent': 'Downloader-FSR-Updater' }
      })
      const location = res.headers.get('location') ?? ''
      const match = location.match(/\/releases\/tag\/v?([A-Za-z0-9._-]+)$/i)
      if (!match) throw new Error('Could not resolve latest release tag.')
      return match[1]
    } finally {
      clearTimeout(timer)
    }
  }

  async updateTools(targetTool?: ToolId): Promise<ToolUpdateSnapshot> {
    if (this.activeUpdate) return this.activeUpdate
    this.activeUpdate = this.runUpdates(targetTool).finally(() => {
      this.activeUpdate = null
    })
    return this.activeUpdate
  }

  async runStartupCheck(autoUpdateEnabled: boolean) {
    if (!autoUpdateEnabled) return
    try {
      const result = await this.checkForUpdates()
      if (this.hasBusyProcesses()) return
      if (result.tools['yt-dlp'].updateAvailable || result.tools.ffmpeg.updateAvailable) {
        await this.updateTools()
      }
    } catch {
      // background startup auto-update is best-effort
    }
  }

  private async runUpdates(targetTool?: ToolId): Promise<ToolUpdateSnapshot> {
    if (this.hasBusyProcesses()) {
      throw new Error('Finish or cancel active downloads before updating engines.')
    }
    this.snapshot.updating = true
    this.emit()

    try {
      if (this.activeCheck) await this.activeCheck
      if (!this.snapshot.lastCheckedAt || (targetTool && !this.snapshot.tools[targetTool].latestVersion)) {
        await this.runCheck()
      }
      const targets: ToolId[] = targetTool ? [targetTool] : ['yt-dlp', 'ffmpeg']
      for (const id of targets) {
        const info = this.snapshot.tools[id]
        if (!info.updateAvailable && info.source !== 'missing') continue
        await this.updateSingleTool(id)
      }
    } finally {
      this.snapshot.updating = false
      this.emit()
    }

    return this.cloneSnapshot()
  }

  private async updateSingleTool(tool: ToolId) {
    const info = this.snapshot.tools[tool]
    const binDir = ToolUpdateService.userBinDir()
    mkdirSync(binDir, { recursive: true })
    const exeName = tool === 'yt-dlp' ? 'yt-dlp.exe' : 'ffmpeg.exe'
    const finalPath = join(binDir, exeName)
    const tmpPath = join(binDir, `${exeName}.${process.pid}.tmp`)

    info.status = 'updating'
    info.progress = 0
    info.error = null
    this.emit()

    let lastEmitAt = 0
    let lastEmitPct = -1
    const onDownloadProgress = (received: number, total: number) => {
      const pct = total > 0 ? Math.max(0, Math.min(99, (received / total) * 100)) : 0
      const now = Date.now()
      if (pct - lastEmitPct >= 2 || now - lastEmitAt >= 150) {
        lastEmitPct = pct
        lastEmitAt = now
        info.progress = pct
        this.emit()
      }
    }

    try {
      let binaryBuffer: Buffer
      if (tool === 'yt-dlp') {
        const remote = this.remoteYtDlp
        const sumsUrl = remote?.sumsUrl ?? `${YT_DLP_LATEST_BASE}/SHA2-256SUMS`
        const exeUrl = remote?.exeUrl ?? `${YT_DLP_LATEST_BASE}/yt-dlp.exe`
        const sumsBuf = await this.fetchBuffer(sumsUrl, 'yt-dlp', {}, MAX_META_BYTES, 20_000)
        const expectedHash = parseYtDlpSha256Sums(sumsBuf.toString('utf8'), 'yt-dlp.exe')
        if (!expectedHash) throw new Error('Official yt-dlp SHA2-256SUMS entry was missing.')
        binaryBuffer = await this.fetchBuffer(exeUrl, 'yt-dlp', {}, MAX_ARCHIVE_BYTES, 120_000, onDownloadProgress)
        this.verifySha256(binaryBuffer, expectedHash, 'yt-dlp.exe')
      } else {
        const remote = this.remoteFfmpeg
        let expectedHash = remote?.sha256 ?? null
        if (!expectedHash) {
          const shaBuf = await this.fetchBuffer(FFMPEG_SHA_URL, 'ffmpeg', {}, MAX_META_BYTES, 20_000)
          expectedHash = parseSingleSha256(shaBuf.toString('utf8'))
        }
        if (!expectedHash) throw new Error('Official FFmpeg SHA-256 checksum was invalid.')
        const zipUrl = remote?.zipUrl ?? FFMPEG_ZIP_URL
        const zipBuf = await this.fetchBuffer(zipUrl, 'ffmpeg', {}, MAX_ARCHIVE_BYTES, 240_000, onDownloadProgress)
        this.verifySha256(zipBuf, expectedHash, 'ffmpeg-release-essentials.zip')
        binaryBuffer = extractFileFromZipBuffer(zipBuf, 'ffmpeg.exe')
      }

      if (binaryBuffer.length < 64 || binaryBuffer[0] !== 0x4d || binaryBuffer[1] !== 0x5a) {
        throw new Error(`Downloaded ${exeName} is not a valid Windows executable.`)
      }

      if (this.hasBusyProcesses()) {
        throw new Error('Download started while updating; retry when idle.')
      }

      writeFileSync(tmpPath, binaryBuffer)
      const verifiedVersion = await this.probeVersion(tool, tmpPath)
      if (!verifiedVersion) {
        throw new Error(`Downloaded ${exeName} failed startup verification.`)
      }

      if (this.hasBusyProcesses()) {
        throw new Error('Download started while updating; retry when idle.')
      }

      renameSync(tmpPath, finalPath)
      await this.refreshSingleLocal(tool)
      info.status = 'updated'
      info.progress = 100
      info.updateAvailable = false
      info.error = null
    } catch (error) {
      try {
        if (existsSync(tmpPath)) unlinkSync(tmpPath)
      } catch {
        // ignore temp cleanup failure
      }
      info.status = 'error'
      info.progress = 0
      info.error = error instanceof Error ? error.message : `Failed to update ${info.name}.`
    }
    this.emit()
  }

  private verifySha256(data: Buffer, expectedHex: string, label: string) {
    const actualHex = createHash('sha256').update(data).digest('hex')
    const actualBuf = Buffer.from(actualHex, 'hex')
    const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'hex')
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new Error(`SHA-256 verification failed for ${label}.`)
    }
  }

  private async fetchBuffer(
    initialUrl: string,
    tool: ToolId,
    extraHeaders: Record<string, string>,
    maxBytes: number,
    timeoutMs: number,
    onProgress?: (receivedBytes: number, totalBytes: number) => void
  ): Promise<Buffer> {
    let currentUrl = initialUrl
    for (let hop = 0; hop < 6; hop++) {
      if (!isAllowedUpdateUrl(currentUrl, tool)) {
        throw new Error(`Blocked untrusted update URL: ${currentUrl}`)
      }
      const controller = new AbortController()
      const stallTimeoutMs = Math.min(timeoutMs, 60_000)
      let timer: ReturnType<typeof setTimeout> | undefined
      const resetTimer = (ms: number) => {
        if (timer) clearTimeout(timer)
        timer = setTimeout(() => controller.abort(), ms)
      }
      resetTimer(stallTimeoutMs)
      try {
        const res = await fetch(currentUrl, {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Downloader-FSR-Updater',
            ...extraHeaders
          }
        })

        if (res.status >= 300 && res.status < 400) {
          const location = res.headers.get('location')
          if (!location) throw new Error(`Redirect (${res.status}) missing location header.`)
          currentUrl = new URL(location, currentUrl).toString()
          continue
        }

        if (!res.ok) {
          throw new Error(`Official server returned HTTP ${res.status}.`)
        }

        const contentLength = Number(res.headers.get('content-length') ?? 0)
        if (contentLength > maxBytes) {
          throw new Error('Official download exceeded safety size limit.')
        }

        const reader = res.body?.getReader()
        if (!reader) {
          const ab = await res.arrayBuffer()
          if (ab.byteLength > maxBytes) throw new Error('Official download exceeded safety size limit.')
          return Buffer.from(ab)
        }

        const chunks: Buffer[] = []
        let total = 0
        while (true) {
          resetTimer(stallTimeoutMs)
          const { done, value } = await reader.read()
          if (done) break
          if (value) {
            total += value.byteLength
            if (total > maxBytes) {
              await reader.cancel().catch(() => {})
              throw new Error('Official download exceeded safety size limit.')
            }
            chunks.push(Buffer.from(value))
            onProgress?.(total, contentLength)
          }
        }
        return Buffer.concat(chunks, total)
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          throw new Error('Download timed out due to a stalled connection. Please retry.')
        }
        if (err instanceof Error && err.message === 'fetch failed') {
          const causeCode = (err as { cause?: { code?: string } }).cause?.code
          throw new Error(causeCode ? `Network error (${causeCode}).` : 'Network connection failed.')
        }
        throw err
      } finally {
        if (timer) clearTimeout(timer)
      }
    }
    throw new Error('Too many redirects while contacting official update server.')
  }
}
