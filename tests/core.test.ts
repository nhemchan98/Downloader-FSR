import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import {
  assertSafeDirectoryPath,
  assertSafeMediaFilePath,
  assertSafeRevealPath,
  isAllowedMediaUrl,
  isPathInsideDir,
  isTrustedRendererUrl,
  sanitizeFilename
} from '../src/main/security.ts'
import {
  compareVersions,
  extractFileFromZipBuffer,
  isAllowedUpdateUrl,
  parseFfmpegVersion,
  parseSingleSha256,
  parseYtDlpSha256Sums
} from '../src/main/updater-helpers.ts'
import {
  detectPlatform,
  formatEta,
  formatSpeed,
  friendlyYtDlpError,
  parseProgressLine,
  pickUniqueFilename
} from '../src/main/yt-dlp-helpers.ts'
import type { DownloadTask } from '../src/shared/contracts.ts'

test('isAllowedMediaUrl allows supported HTTPS domains and rejects unsafe URLs', () => {
  assert.equal(isAllowedMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ').hostname, 'www.youtube.com')
  assert.equal(isAllowedMediaUrl('https://youtu.be/dQw4w9WgXcQ').hostname, 'youtu.be')
  assert.equal(isAllowedMediaUrl('https://vm.tiktok.com/ZM123/').hostname, 'vm.tiktok.com')
  assert.equal(isAllowedMediaUrl('https://fb.watch/abc/').hostname, 'fb.watch')
  assert.equal(isAllowedMediaUrl('https://www.capcut.com/t/Zs812345/').hostname, 'www.capcut.com')
  assert.throws(() => isAllowedMediaUrl('http://youtube.com/watch?v=1'))
  assert.throws(() => isAllowedMediaUrl('https://user:pass@youtube.com/watch?v=1'))
  assert.throws(() => isAllowedMediaUrl('https://youtube.com:8443/watch?v=1'))
  assert.throws(() => isAllowedMediaUrl('https://127.0.0.1/watch?v=1'))
  assert.throws(() => isAllowedMediaUrl('https://localhost/watch?v=1'))
})

test('isTrustedRendererUrl restricts file URLs to the built renderer entry', () => {
  const rendererHtml = 'D:\\My Coding\\downloader-fsr\\out\\renderer\\index.html'
  assert.equal(isTrustedRendererUrl('file:///D:/My%20Coding/downloader-fsr/out/renderer/index.html', rendererHtml), true)
  assert.equal(isTrustedRendererUrl('file:///C:/Windows/System32/evil.html', rendererHtml), false)
  assert.equal(isTrustedRendererUrl('https://evil.example/index.html', rendererHtml), false)
})

test('assertSafeDirectoryPath and assertSafeRevealPath prevent traversal and UNC paths', () => {
  const tempDir = mkdtempSync(join(tmpdir(), 'fsr-test-'))
  try {
    const safeFile = join(tempDir, 'clip [12345678].mp4')
    const unsafeExe = join(tempDir, 'payload.exe')
    writeFileSync(safeFile, 'test')
    writeFileSync(unsafeExe, 'test')
    assert.equal(isPathInsideDir(safeFile, tempDir), true)
    assert.equal(isPathInsideDir(tempDir, tempDir), false)
    assert.equal(assertSafeRevealPath(safeFile, tempDir, []), safeFile)
    assert.equal(assertSafeMediaFilePath(safeFile, tempDir, []), safeFile)
    assert.throws(() => assertSafeMediaFilePath(unsafeExe, tempDir, []))
    assert.throws(() => assertSafeRevealPath(join(tempDir, 'missing.mp4'), tempDir, []))
    assert.throws(() => assertSafeRevealPath('C:\\Windows\\System32\\cmd.exe', tempDir, []))
    assert.throws(() => assertSafeRevealPath('\\\\evil-server\\share\\file.mp4', tempDir, []))
    assert.throws(() => assertSafeDirectoryPath('\\\\evil-server\\share'))
    assert.throws(() => assertSafeDirectoryPath('relative\\path'))
    assert.throws(() => assertSafeDirectoryPath(safeFile))
  } finally {
    rmSync(tempDir, { recursive: true, force: true })
  }
})

test('sanitizeFilename blocks invalid chars and Windows reserved names', () => {
  assert.equal(sanitizeFilename('CON'), '_CON')
  assert.equal(sanitizeFilename('nul'), '_nul')
  assert.equal(sanitizeFilename('...'), 'media')
  assert.equal(sanitizeFilename('hello<world>?.mp4 '), 'hello_world__.mp4')
})

test('parseProgressLine parses yt-dlp _percent_str, _speed_str, _eta_str and finished status', () => {
  const task: DownloadTask = {
    id: '11111111-1111-1111-1111-111111111111',
    url: 'https://www.youtube.com/watch?v=1',
    title: 'Test',
    thumbnail: null,
    platform: 'YouTube',
    kind: 'video',
    formatId: 'best',
    status: 'downloading',
    progress: 0,
    speed: '',
    eta: '',
    downloadedBytes: 0,
    totalBytes: 0,
    filePath: null,
    error: null,
    createdAt: 1
  }

  const parsed = parseProgressLine(
    'FSR_PROGRESS:{"status":"downloading","downloaded_bytes":5242880,"total_bytes":10485760,"_percent_str":" 50.0%","_speed_str":" 2.50MiB/s","_eta_str":"00:02"}',
    task
  )
  assert.equal(parsed, true)
  assert.equal(task.progress, 50)
  assert.equal(task.speed, '2.50MiB/s')
  assert.equal(task.eta, '00:02')
  assert.equal(task.downloadedBytes, 5242880)

  parseProgressLine(
    'FSR_PROGRESS:{"status":"finished","downloaded_bytes":10485760,"total_bytes":10485760}',
    task
  )
  assert.equal(task.progress, 100)
  assert.equal(task.speed, 'Processing…')
  assert.equal(task.eta, '00:00')
})

test('yt-dlp helper formatters and error mapping behave as expected', () => {
  assert.equal(detectPlatform('https://youtu.be/abc'), 'YouTube')
  assert.equal(detectPlatform('https://www.tiktok.com/@a/video/1'), 'TikTok')
  assert.equal(detectPlatform('https://fb.watch/xyz/'), 'Facebook')
  assert.equal(formatSpeed(2048), '2.0 KB/s')
  assert.equal(formatEta(125), '02:05')
  assert.match(friendlyYtDlpError('ERROR: ffmpeg is not installed', 1), /FFmpeg was not found/)
  assert.match(friendlyYtDlpError('ERROR: Unsupported URL: https://example.com', 1), /not supported/)
  assert.equal(pickUniqueFilename('My Song', '.mp3', ['Other.mp3']), 'My Song.mp3')
  assert.equal(pickUniqueFilename('My Song', '.mp3', ['my song.mp3', 'My Song (2).mp3']), 'My Song (3).mp3')
})

test('updater helpers compare versions, parse checksums and validate official hosts', () => {
  assert.equal(compareVersions('2026.10.26', '2026.11.01'), -1)
  assert.equal(compareVersions('2026.10.26', '2026.10.26'), 0)
  assert.equal(compareVersions('9.0.2-full_build-www.gyan.dev', '9.0.2'), 0)
  assert.equal(compareVersions('9.0.2', '9.1'), -1)
  assert.equal(compareVersions('10.0', '9.0.2'), 1)

  assert.equal(
    parseFfmpegVersion('ffmpeg version 9.0.2-full_build-www.gyan.dev Copyright (c) 2000-2026'),
    '9.0.2'
  )

  const sampleHash = 'a'.repeat(64)
  assert.equal(parseYtDlpSha256Sums(`${sampleHash}  yt-dlp.exe\n${'b'.repeat(64)}  yt-dlp`, 'yt-dlp.exe'), sampleHash)
  assert.equal(parseSingleSha256(`${sampleHash}  ffmpeg-release-essentials.zip\n`), sampleHash)

  assert.equal(isAllowedUpdateUrl('https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp.exe', 'yt-dlp'), true)
  assert.equal(isAllowedUpdateUrl('https://objects.githubusercontent.com/file.exe', 'yt-dlp'), true)
  assert.equal(isAllowedUpdateUrl('https://evil.example.com/yt-dlp.exe', 'yt-dlp'), false)
  assert.equal(isAllowedUpdateUrl('https://www.gyan.dev/ffmpeg/builds/release-version', 'ffmpeg'), true)
  assert.equal(isAllowedUpdateUrl('http://www.gyan.dev/ffmpeg/builds/release-version', 'ffmpeg'), false)
})

test('extractFileFromZipBuffer extracts deflated ffmpeg.exe cleanly', () => {
  const entryName = Buffer.from('ffmpeg-9.1-essentials_build/bin/ffmpeg.exe', 'utf8')
  const rawPayload = Buffer.from('MZ_FAKE_FFMPEG_BINARY_FOR_TEST', 'utf8')
  const compressed = deflateRawSync(rawPayload)

  const localHeader = Buffer.alloc(30 + entryName.length)
  localHeader.writeUInt32LE(0x04034b50, 0)
  localHeader.writeUInt16LE(20, 4)
  localHeader.writeUInt16LE(8, 8)
  localHeader.writeUInt32LE(compressed.length, 18)
  localHeader.writeUInt32LE(rawPayload.length, 22)
  localHeader.writeUInt16LE(entryName.length, 26)
  entryName.copy(localHeader, 30)

  const centralHeader = Buffer.alloc(46 + entryName.length)
  centralHeader.writeUInt32LE(0x02014b50, 0)
  centralHeader.writeUInt16LE(20, 4)
  centralHeader.writeUInt16LE(20, 6)
  centralHeader.writeUInt16LE(8, 10)
  centralHeader.writeUInt32LE(compressed.length, 20)
  centralHeader.writeUInt32LE(rawPayload.length, 24)
  centralHeader.writeUInt16LE(entryName.length, 28)
  centralHeader.writeUInt32LE(0, 42)
  entryName.copy(centralHeader, 46)

  const centralDirOffset = localHeader.length + compressed.length
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(1, 8)
  eocd.writeUInt16LE(1, 10)
  eocd.writeUInt32LE(centralHeader.length, 12)
  eocd.writeUInt32LE(centralDirOffset, 16)

  const zip = Buffer.concat([localHeader, compressed, centralHeader, eocd])
  const extracted = extractFileFromZipBuffer(zip, 'ffmpeg.exe')
  assert.deepEqual(extracted, rawPayload)
})

