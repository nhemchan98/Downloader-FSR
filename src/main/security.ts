import type { IpcMainInvokeEvent, WebContents } from 'electron'
import { existsSync, mkdirSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const WINDOWS_RESERVED_NAMES = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const PRIVATE_OR_LOCAL_HOST = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|0\.0\.0\.0|\[?::1\]?$)/i
const SAFE_MEDIA_FILE_EXT = /\.(mp4|mkv|webm|mov|avi|m4v|mp3|m4a|wav|flac|ogg|opus|aac)$/i

function normalizeFilePathForCompare(target: string): string {
  const resolved = resolve(target)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function resolveRealPathIfExists(target: string): string {
  const resolved = resolve(target)
  try {
    return existsSync(resolved) ? realpathSync(resolved) : resolved
  } catch {
    return resolved
  }
}

export function isTrustedRendererUrl(targetUrl: string, rendererHtmlPath: string): boolean {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    try {
      return new URL(targetUrl).origin === new URL(devUrl).origin
    } catch {
      return false
    }
  }
  try {
    const parsed = new URL(targetUrl)
    if (parsed.protocol !== 'file:') return false
    return normalizeFilePathForCompare(fileURLToPath(parsed)) === normalizeFilePathForCompare(rendererHtmlPath)
  } catch {
    return false
  }
}

export function assertTrustedSender(event: IpcMainInvokeEvent, contents: WebContents, rendererHtmlPath: string): void {
  if (contents.isDestroyed() || event.sender !== contents || event.senderFrame !== contents.mainFrame) {
    throw new Error('Untrusted IPC sender')
  }
  const frameUrl = event.senderFrame?.url ?? ''
  if (!isTrustedRendererUrl(frameUrl, rendererHtmlPath)) {
    throw new Error('IPC request from an untrusted frame')
  }
}

export function isAllowedMediaUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw.trim())
  } catch {
    throw new Error('Please enter a valid URL.')
  }
  if (url.protocol !== 'https:') throw new Error('Only HTTPS links are supported.')
  if (url.username || url.password) throw new Error('URLs containing embedded credentials are not allowed.')
  if (url.port && url.port !== '443') throw new Error('Custom ports are not allowed.')
  const host = url.hostname.toLowerCase().replace(/\.+$/, '')
  if (!host || !host.includes('.') || PRIVATE_OR_LOCAL_HOST.test(host) || /\.(local|internal|localhost)$/i.test(host) || /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':')) {
    throw new Error('Local or private network URLs are not allowed.')
  }
  return url
}

export function assertSafeDirectoryPath(rawPath: string): string {
  const trimmed = rawPath.trim()
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) throw new Error('Invalid download directory path.')
  if (/^(\\\\|\/\/)/.test(trimmed)) throw new Error('Network or UNC paths are not allowed for the download folder.')
  if (!isAbsolute(trimmed)) throw new Error('Download directory must be an absolute local path.')
  const resolved = resolve(trimmed)
  if (existsSync(resolved)) {
    const stat = statSync(resolved)
    if (!stat.isDirectory()) throw new Error('Download path points to a file instead of a folder.')
  } else {
    mkdirSync(resolved, { recursive: true })
  }
  return resolved
}

export function isPathInsideDir(targetPath: string, baseDir: string): boolean {
  const target = normalizeFilePathForCompare(resolveRealPathIfExists(targetPath))
  const base = normalizeFilePathForCompare(resolveRealPathIfExists(baseDir))
  const rel = relative(base, target)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

export function assertSafeRevealPath(rawPath: string, downloadDir: string, knownFilePaths: Iterable<string>): string {
  const trimmed = rawPath.trim()
  if (!trimmed || /[\x00-\x1F]/.test(trimmed)) throw new Error('Invalid file path.')
  if (/^(\\\\|\/\/)/.test(trimmed) || !isAbsolute(trimmed)) throw new Error('Invalid file path.')
  const resolved = resolve(trimmed)
  if (!existsSync(resolved) || !statSync(resolved).isFile()) {
    throw new Error('Downloaded file was not found on disk. It may have been moved or deleted.')
  }
  const realTarget = resolveRealPathIfExists(resolved)
  const normalizedReal = normalizeFilePathForCompare(realTarget)
  let isKnown = false
  for (const known of knownFilePaths) {
    if (normalizeFilePathForCompare(resolveRealPathIfExists(known)) === normalizedReal) {
      isKnown = true
      break
    }
  }
  if (!isKnown && !isPathInsideDir(realTarget, downloadDir)) {
    throw new Error('Access denied: file is outside the download directory.')
  }
  return realTarget
}

export function assertSafeMediaFilePath(rawPath: string, downloadDir: string, knownFilePaths: Iterable<string>): string {
  const safePath = assertSafeRevealPath(rawPath, downloadDir, knownFilePaths)
  if (!SAFE_MEDIA_FILE_EXT.test(safePath)) {
    throw new Error('Unsupported file type for direct playback.')
  }
  return safePath
}

export function sanitizeFilename(title: string): string {
  let clean = title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '_').replace(/[. ]+$/g, '').slice(0, 160).trim()
  if (!clean || clean === '.' || clean === '..') clean = 'media'
  if (WINDOWS_RESERVED_NAMES.test(clean)) clean = `_${clean}`
  return clean
}
