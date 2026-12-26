import type { DownloadTask } from '../shared/contracts'

export function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, '').trim()
}

export function formatSpeed(bytesPerSec: unknown): string {
  const n = Number(bytesPerSec)
  if (!Number.isFinite(n) || n <= 0) return ''
  if (n < 1024) return `${n.toFixed(0)} B/s`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB/s`
  return `${(n / 1048576).toFixed(2)} MB/s`
}

export function formatEta(seconds: unknown): string {
  const n = Number(seconds)
  if (!Number.isFinite(n) || n < 0) return ''
  const total = Math.floor(n)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hrs > 0) return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function detectPlatform(url: string): string {
  const host = new URL(url).hostname.toLowerCase()
  if (/youtube|youtu\.be/.test(host)) return 'YouTube'
  if (/tiktok/.test(host)) return 'TikTok'
  if (/douyin/.test(host)) return 'Douyin'
  if (/instagram|instagr\.am/.test(host)) return 'Instagram'
  if (/threads\./.test(host)) return 'Threads'
  if (/(^|\.)(x|twitter)\.com$/.test(host)) return 'X'
  if (/vimeo\.com/.test(host)) return 'Vimeo'
  if (/twitch\.tv/.test(host)) return 'Twitch'
  if (/bilibili|b23\.tv/.test(host)) return 'Bilibili'
  if (/soundcloud\.com/.test(host)) return 'SoundCloud'
  if (/reddit|redd\.it/.test(host)) return 'Reddit'
  if (/pinterest|pin\.it/.test(host)) return 'Pinterest'
  if (/dailymotion|dai\.ly/.test(host)) return 'Dailymotion'
  if (/facebook|fb\.(watch|com|me|gg)/.test(host)) return 'Facebook'
  return host.replace(/^www\./, '')
}

export function parseProgressLine(line: string, task: DownloadTask): boolean {
  const marker = 'FSR_PROGRESS:'
  const index = line.indexOf(marker)
  if (index < 0) return false
  try {
    const p = JSON.parse(line.slice(index + marker.length))
    const downloaded = Number(p.downloaded_bytes ?? 0)
    const total = Number(p.total_bytes ?? p.total_bytes_estimate ?? 0)
    task.downloadedBytes = Number.isFinite(downloaded) ? downloaded : 0
    task.totalBytes = Number.isFinite(total) ? total : 0

    const rawPercent = stripAnsi(String(p.percent ?? p._percent_str ?? '')).replace('%', '')
    let percent = Number.parseFloat(rawPercent)
    if (!Number.isFinite(percent)) {
      percent = task.totalBytes > 0 ? (task.downloadedBytes / task.totalBytes) * 100 : (p.status === 'finished' ? 100 : task.progress)
    }
    task.progress = Math.max(0, Math.min(100, percent))

    const rawSpeed = stripAnsi(String(p.speed_str ?? p._speed_str ?? ''))
    const rawEta = stripAnsi(String(p.eta_str ?? p._eta_str ?? ''))
    if (p.status === 'finished') {
      task.speed = 'Processing…'
      task.eta = '00:00'
    } else {
      task.speed = rawSpeed && rawSpeed !== 'N/A' && rawSpeed !== 'Unknown' ? rawSpeed : formatSpeed(p.speed)
      task.eta = rawEta && rawEta !== 'N/A' && rawEta !== 'Unknown' ? rawEta : formatEta(p.eta)
    }
    return true
  } catch {
    return false
  }
}

export function friendlyYtDlpError(stderr: string, code: number | null): string {
  const clean = stripAnsi(stderr.split(/\r?\n/).filter(Boolean).slice(-4).join(' '))
  if (/ffmpeg.*not found|ffmpeg is not installed/i.test(clean)) {
    return 'FFmpeg was not found. Add ffmpeg.exe to resources/bin or install it on PATH.'
  }
  if (/unsupported url/i.test(clean)) return 'This link is not supported by the installed yt-dlp version.'
  return clean.slice(-700) || `yt-dlp exited with code ${code ?? 'unknown'}.`
}

export function pickUniqueFilename(safeTitle: string, ext: string, existingNames: Iterable<string>): string {
  const existingLower = new Set(Array.from(existingNames, name => name.toLowerCase()))
  const primary = `${safeTitle}${ext}`
  if (!existingLower.has(primary.toLowerCase())) return primary
  for (let n = 2; n < 10_000; n++) {
    const numbered = `${safeTitle} (${n})${ext}`
    if (!existingLower.has(numbered.toLowerCase())) return numbered
  }
  return `${safeTitle} (${Date.now()})${ext}`
}

