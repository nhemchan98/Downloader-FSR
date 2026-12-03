# Downloader FSR

A local-first Electron desktop app for downloading media from supported YouTube, Facebook and TikTok URLs with yt-dlp and FFmpeg. Use it only for content you own, have permission to download, or are otherwise legally entitled to save. It does not bypass DRM, paywalls, private-account restrictions or other access controls.

## Requirements

- Windows 10/11 x64 (primary target)
- Node.js 22 LTS or newer and npm
- yt-dlp and FFmpeg binaries (see below)

## Setup

```powershell
# 1. Install dependencies
npm install

# 2. Put trusted binaries here (recommended for packaging)
# resources/bin/yt-dlp.exe
# resources/bin/ffmpeg.exe

# 3. Start the desktop app
npm run dev

# 4. Type-check, test and build
npm run typecheck
npm run test
npm run build

# 5. Create the Windows NSIS installer
npm run dist:win
```

The app also searches the system `PATH` for `yt-dlp` and `ffmpeg` if the bundled executables are absent. For a distributable installer, put both Windows x64 executables in `resources/bin` before running `npm run dist:win`.

## Official binary sources

- yt-dlp: https://github.com/yt-dlp/yt-dlp/releases
- FFmpeg: https://ffmpeg.org/download.html (Windows builds are linked from the official download page)

Verify downloads and comply with each tool's license and the media platform's terms. yt-dlp is distributed under The Unlicense; FFmpeg licensing depends on the build configuration. Do not redistribute third-party binaries without reviewing their licenses.

## Features

- URL validation restricted to HTTPS YouTube, Facebook and TikTok hostnames
- Paste button automatically triggers metadata analysis and format selection
- Video download (MP4) and MP3 audio extraction
- Concurrent queue (1–4 tasks), progress, speed and ETA when yt-dlp reports them
- Cancel active or queued tasks, retry failed/cancelled tasks
- Local settings and searchable task history (individual removal and two-step clear history)
- Choose download folder, play/open completed media files, and reveal files in Explorer
- Light mode default with Light/Dark theme toggle
- Official engine update checker for `yt-dlp` (GitHub Releases) and `FFmpeg` (`gyan.dev`) with SHA-256 verification and startup pop-up prompt when newer versions exist
- Secure Electron preload bridge, validated IPC, context isolation, sandbox and restrictive navigation
- Windows NSIS installer and portable build configurations

## Notes / known constraints

- Platform extraction compatibility changes over time. Check Settings or the startup prompt regularly to keep `yt-dlp` updated.
- Some videos expose separate video-only and audio-only formats. yt-dlp merges them using FFmpeg. The quality list shows formats returned by the extractor; `Best available` uses yt-dlp's best-video-plus-audio fallback selector.
- Audio mode extracts MP3 and therefore requires FFmpeg.
- The app intentionally does not implement login-cookie import, browser-profile scraping, DRM circumvention, private content access or proxy evasion.
- Engine updates downloaded in-app are stored in `userData/bin` so installation folders like `Program Files` never need elevation.
- For production distribution, code-sign the Windows installer before publishing to end users.

## Architecture

- `src/main`: Electron main process, process manager, queue and IPC handlers
- `src/preload`: narrow `contextBridge` API
- `src/renderer`: React UI, Zustand store and Tailwind styles
- `src/shared`: IPC contracts shared between processes
- `resources/bin`: optional bundled yt-dlp and FFmpeg binaries
