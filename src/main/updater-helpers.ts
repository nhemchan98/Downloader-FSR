import { inflateRawSync } from 'node:zlib'

const YT_DLP_HOSTS = new Set([
  'api.github.com',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

const FFMPEG_HOSTS = new Set([
  'www.gyan.dev',
  'gyan.dev',
  'github.com',
  'objects.githubusercontent.com',
  'release-assets.githubusercontent.com'
])

const MAX_EXTRACTED_BINARY_BYTES = 450 * 1024 * 1024

function extractNumericParts(raw: string): number[] | null {
  const cleaned = raw.trim().replace(/^v/i, '')
  const match = cleaned.match(/^(\d+(?:\.\d+)*)/)
  if (!match) return null
  return match[1].split('.').map(part => Number.parseInt(part, 10))
}

export function compareVersions(current: string, latest: string): number {
  const a = extractNumericParts(current)
  const b = extractNumericParts(latest)
  if (!a || !b) return current.trim().localeCompare(latest.trim())
  const maxLen = Math.max(a.length, b.length)
  for (let i = 0; i < maxLen; i++) {
    const av = a[i] ?? 0
    const bv = b[i] ?? 0
    if (av < bv) return -1
    if (av > bv) return 1
  }
  return 0
}

export function parseYtDlpSha256Sums(content: string, filename = 'yt-dlp.exe'): string | null {
  const target = filename.toLowerCase()
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^([a-fA-F0-9]{64})\s+\*?(.+)$/)
    if (!match) continue
    const entryName = match[2].trim().replace(/^\.\//, '').toLowerCase()
    if (entryName === target) return match[1].toLowerCase()
  }
  return null
}

export function parseSingleSha256(content: string): string | null {
  const match = content.trim().match(/^([a-fA-F0-9]{64})(?:\s|$)/)
  return match ? match[1].toLowerCase() : null
}

export function parseFfmpegVersion(output: string): string | null {
  const firstLine = output.split(/\r?\n/, 1)[0] ?? ''
  const match = firstLine.match(/^ffmpeg version\s+([^\s]+)/i)
  if (!match) return null
  const numeric = match[1].match(/^(\d+(?:\.\d+)+)/)
  return numeric ? numeric[1] : match[1]
}

export function isAllowedUpdateUrl(rawUrl: string, tool: 'yt-dlp' | 'ffmpeg'): boolean {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    return false
  }
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return false
  if (parsed.port && parsed.port !== '443') return false
  const allowed = tool === 'yt-dlp' ? YT_DLP_HOSTS : FFMPEG_HOSTS
  return allowed.has(parsed.hostname.toLowerCase())
}

export function extractFileFromZipBuffer(zipBuffer: Buffer, targetFilename: string): Buffer {
  const targetLower = targetFilename.toLowerCase()
  const minEocdOffset = Math.max(0, zipBuffer.length - 65557)
  let eocdOffset = -1
  for (let i = zipBuffer.length - 22; i >= minEocdOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i
      break
    }
  }
  if (eocdOffset === -1) throw new Error('Invalid FFmpeg ZIP archive (missing directory header).')

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10)
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16)
  let offset = centralDirOffset

  for (let i = 0; i < totalEntries; i++) {
    if (offset + 46 > zipBuffer.length || zipBuffer.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error('Corrupted FFmpeg ZIP central directory.')
    }
    const compressionMethod = zipBuffer.readUInt16LE(offset + 10)
    const compressedSize = zipBuffer.readUInt32LE(offset + 20)
    const uncompressedSize = zipBuffer.readUInt32LE(offset + 24)
    const nameLen = zipBuffer.readUInt16LE(offset + 28)
    const extraLen = zipBuffer.readUInt16LE(offset + 30)
    const commentLen = zipBuffer.readUInt16LE(offset + 32)
    const localHeaderOffset = zipBuffer.readUInt32LE(offset + 42)
    const entryName = zipBuffer
      .subarray(offset + 46, offset + 46 + nameLen)
      .toString('utf8')
      .replace(/\\/g, '/')
      .toLowerCase()

    if (entryName === targetLower || entryName.endsWith(`/${targetLower}`)) {
      if (uncompressedSize > MAX_EXTRACTED_BINARY_BYTES) {
        throw new Error('Extracted binary exceeds safety size limit.')
      }
      if (localHeaderOffset + 30 > zipBuffer.length || zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
        throw new Error('Corrupted FFmpeg ZIP local file header.')
      }
      const lfNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26)
      const lfExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28)
      const dataStart = localHeaderOffset + 30 + lfNameLen + lfExtraLen
      const dataEnd = dataStart + compressedSize
      if (dataEnd > zipBuffer.length) throw new Error('Truncated FFmpeg ZIP entry.')
      const payload = zipBuffer.subarray(dataStart, dataEnd)
      if (compressionMethod === 0) return Buffer.from(payload)
      if (compressionMethod === 8) return inflateRawSync(payload, { maxOutputLength: MAX_EXTRACTED_BINARY_BYTES })
      throw new Error(`Unsupported ZIP compression method (${compressionMethod}).`)
    }

    offset += 46 + nameLen + extraLen + commentLen
  }

  throw new Error(`${targetFilename} was not found inside the downloaded archive.`)
}

