import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Check, ChevronDown, CircleHelp, ClipboardPaste, Cpu, Download, ExternalLink,
  FileAudio, FileVideo, FolderOpen, Gauge, History, Home, Link2, ListPlus, LoaderCircle, Moon, Music2,
  Play, Plus, RefreshCw, RotateCcw, Search, Settings2, ShieldCheck, SlidersHorizontal, Sun, Trash2, Video, X
} from 'lucide-react'
import type { AppSettings, AppUpdateInfo, MediaFormat, MediaInfo, MediaKind, DownloadTask, ToolId, ToolSource, ToolUpdateSnapshot } from '../../shared/contracts'
import { useDownloadStore } from './stores/download-store'
import { translations, type Lang } from './i18n'
import appLogo from './assets/logo.png'

type Page = 'home' | 'downloads' | 'history' | 'settings'

const formatDuration = (seconds: number | null) => {
  if (seconds == null || !Number.isFinite(seconds)) return '—'
  const total = Math.floor(seconds)
  const hrs = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hrs > 0
    ? `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
    : `${mins}:${String(secs).padStart(2, '0')}`
}

const formatBytes = (bytes?: number) => {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

const statusLabel: Record<DownloadTask['status'], string> = {
  queued: 'Queued',
  analyzing: 'Preparing',
  downloading: 'Downloading',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled'
}

export default function App() {
  const [page, setPage] = useState<Page>('home')
  const [url, setUrl] = useState('')
  const [analyzedUrl, setAnalyzedUrl] = useState('')
  const [kind, setKind] = useState<MediaKind>('video')
  const [media, setMedia] = useState<MediaInfo | null>(null)
  const [selectedFormat, setSelectedFormat] = useState('best')
  const [includeSubtitles, setIncludeSubtitles] = useState(false)
  const [batchMode, setBatchMode] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [selectedPlaylistUrls, setSelectedPlaylistUrls] = useState<string[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [savedCapacity, setSavedCapacity] = useState(2)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [confirmClear, setConfirmClear] = useState(false)
  const [toolStatus, setToolStatus] = useState<ToolUpdateSnapshot | null>(null)
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('fsr:theme') === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  const [lang, setLang] = useState<Lang>(() => {
    try {
      return localStorage.getItem('fsr:lang') === 'km' ? 'km' : 'en'
    } catch {
      return 'en'
    }
  })
  const t = translations[lang]
  const analyzeSeqRef = useRef(0)
  const prevThemeRef = useRef(theme)
  const tasks = useDownloadStore(s => s.tasks)
  const setTasks = useDownloadStore(s => s.setTasks)
  const upsert = useDownloadStore(s => s.upsert)
  const removeFromStore = useDownloadStore(s => s.remove)
  const clearStoreHistory = useDownloadStore(s => s.clearHistory)

  useEffect(() => {
    const unsubscribeTasks = window.fsr.onTaskUpdate(upsert)
    const unsubscribeTools = window.fsr.onToolUpdate(setToolStatus)
    const unsubscribeApp = window.fsr.onAppUpdate(setAppUpdate)
    window.fsr.getTasks().then(setTasks).catch(e => setError(e instanceof Error ? e.message : 'Could not load tasks.'))
    window.fsr.getSettings().then(value => {
      setSettings(value)
      setSavedCapacity(value.maxConcurrent)
      setKind(value.defaultKind)
    }).catch(e => setError(e instanceof Error ? e.message : 'Could not load settings.'))
    window.fsr.getToolStatus().then(setToolStatus).catch(() => {})
    window.fsr.getAppUpdateStatus().then(setAppUpdate).catch(() => {})
    return () => {
      unsubscribeTasks()
      unsubscribeTools()
      unsubscribeApp()
    }
  }, [setTasks, upsert])

  useLayoutEffect(() => {
    const root = document.documentElement
    const switched = prevThemeRef.current !== theme
    prevThemeRef.current = theme
    let rafId = 0
    if (switched) root.classList.add('theme-switching')
    root.dataset.theme = theme
    if (switched) {
      void root.offsetHeight
      rafId = requestAnimationFrame(() => {
        rafId = requestAnimationFrame(() => root.classList.remove('theme-switching'))
      })
    }
    try { localStorage.setItem('fsr:theme', theme) } catch {}
    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      root.classList.remove('theme-switching')
    }
  }, [theme])

  useEffect(() => {
    try { localStorage.setItem('fsr:lang', lang) } catch {}
  }, [lang])

  useEffect(() => {
    if (!showHelpModal && !showUpdateModal) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (showHelpModal) setShowHelpModal(false)
      if (showUpdateModal && !toolStatus?.updating) setShowUpdateModal(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showHelpModal, showUpdateModal, toolStatus?.updating])

  const activeTasks = useMemo(() => tasks.filter(t => ['queued', 'analyzing', 'downloading'].includes(t.status)), [tasks])
  const completedCount = useMemo(() => tasks.filter(t => t.status === 'completed').length, [tasks])
  const toolUpdateCount = useMemo(() => {
    if (!toolStatus) return 0
    return (['yt-dlp', 'ffmpeg'] as const).filter(id => toolStatus.tools[id].updateAvailable).length
  }, [toolStatus])
  const updatingTool = useMemo(() => {
    if (!toolStatus) return null
    const id = (['yt-dlp', 'ffmpeg'] as const).find(item => toolStatus.tools[item].status === 'updating')
    return id ? toolStatus.tools[id] : null
  }, [toolStatus])
  const historyTasks = useMemo(() => {
    const q = historyQuery.trim().toLowerCase()
    return tasks.filter(t => {
      if (!['completed', 'failed', 'cancelled'].includes(t.status)) return false
      if (!q) return true
      return t.title.toLowerCase().includes(q) || t.platform.toLowerCase().includes(q) || t.kind.toLowerCase().includes(q)
    })
  }, [tasks, historyQuery])
  const recentTasks = tasks.slice(0, 4)
  const videoQualities = useMemo(() => {
    if (!media) return []
    const grouped = new Map<string, { format: MediaFormat; height: number }>()
    const score = (f: MediaFormat) =>
      (f.ext.toLowerCase() === 'mp4' ? 4 : 0) + (f.hasAudio ? 2 : 0) + (f.filesize ? 1 : 0)

    for (const f of media.formats) {
      if (!f.hasVideo) continue
      const height = parseVideoHeight(f)
      const key = height > 0 ? String(height) : f.resolution
      const existing = grouped.get(key)
      if (!existing || score(f) > score(existing.format)) {
        grouped.set(key, { format: f, height })
      }
    }

    return [...grouped.values()]
      .sort((a, b) => b.height - a.height)
      .map(({ format, height }) => ({
        format,
        height,
        label: height > 0 ? qualityLabel(height) : format.resolution
      }))
  }, [media])

  async function pasteFromClipboard() {
    setError('')
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (!text) { setError('Your clipboard is empty.'); return }
      const lines = extractBatchLinks(text)
      if (lines.length > 1) {
        setBatchMode(true)
        setBatchText(lines.join('\n'))
        setMedia(null)
        setAnalyzedUrl('')
        return
      }
      setBatchMode(false)
      setUrl(text)
      void analyze(text)
    } catch {
      setError('Could not read clipboard. Press Ctrl+V inside the link box.')
    }
  }

  async function analyze(overrideUrl?: string) {
    if (analyzing) return
    const targetUrl = (overrideUrl ?? url).trim()
    setError(''); setNotice(''); setMedia(null); setAnalyzedUrl(''); setSelectedPlaylistUrls([])
    if (!targetUrl) { setError('Paste a video or audio link first.'); return }
    const seq = ++analyzeSeqRef.current
    setAnalyzing(true)
    try {
      const result = await window.fsr.analyze(targetUrl)
      if (seq !== analyzeSeqRef.current) return
      setMedia(result)
      setAnalyzedUrl(targetUrl)
      if (result.playlistItems?.length) {
        setSelectedPlaylistUrls(result.playlistItems.map(item => item.url))
      } else {
        const preferred = result.formats.find(f => f.hasVideo && f.hasAudio) ?? result.formats.find(f => f.hasVideo)
        setSelectedFormat(preferred?.formatId ?? 'best')
      }
    } catch (e) {
      if (seq === analyzeSeqRef.current) setError(e instanceof Error ? e.message : 'Could not analyze this link.')
    } finally {
      if (seq === analyzeSeqRef.current) setAnalyzing(false)
    }
  }

  async function startDownload() {
    if (!media || !analyzedUrl || submitting) return
    setError(''); setNotice(''); setSubmitting(true)
    try {
      if (media.playlistItems?.length) {
        if (!selectedPlaylistUrls.length) {
          setError('Select at least one video from the playlist.')
          return
        }
        await window.fsr.enqueueBatch(
          selectedPlaylistUrls.map(itemUrl => ({
            url: itemUrl,
            kind,
            formatId: kind === 'audio' ? 'bestaudio/best' : 'best',
            includeSubtitles: kind === 'video' ? includeSubtitles : false
          }))
        )
        setNotice(`Added ${selectedPlaylistUrls.length} playlist item${selectedPlaylistUrls.length > 1 ? 's' : ''} to queue.`)
      } else {
        const selected = media.formats.find(f => f.formatId === selectedFormat)
        const formatId = kind === 'audio' ? 'bestaudio/best' : selected && !selected.hasAudio ? `${selectedFormat}+bestaudio/best` : selectedFormat
        await window.fsr.enqueue({
          url: analyzedUrl,
          kind,
          formatId,
          includeSubtitles: kind === 'video' ? includeSubtitles : false
        })
        setNotice('Added to your download queue.')
      }
      setMedia(null)
      setAnalyzedUrl('')
      setSelectedPlaylistUrls([])
      setUrl('')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start download.')
    } finally {
      setSubmitting(false)
    }
  }

  async function startBatchDownload() {
    if (submitting) return
    const links = extractBatchLinks(batchText)
    if (!links.length) {
      setError('Paste at least one valid HTTPS link.')
      return
    }
    setError(''); setNotice(''); setSubmitting(true)
    try {
      await window.fsr.enqueueBatch(
        links.map(link => ({
          url: link,
          kind,
          formatId: kind === 'audio' ? 'bestaudio/best' : 'best',
          includeSubtitles: kind === 'video' ? includeSubtitles : false
        }))
      )
      setNotice(`Added ${links.length} link${links.length > 1 ? 's' : ''} to your download queue.`)
      setBatchText('')
      setBatchMode(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not queue batch links.')
    } finally {
      setSubmitting(false)
    }
  }

  async function retryTask(task: DownloadTask) {
    setError(''); setNotice('')
    try {
      await window.fsr.enqueue({ url: task.url, kind: task.kind, formatId: task.formatId, includeSubtitles: task.includeSubtitles })
      setNotice(`Re-queued "${task.title}".`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not retry download.')
    }
  }

  async function saveSettings() {
    if (!settings) return
    setSaving(true); setError(''); setNotice('')
    try {
      const next = await window.fsr.saveSettings(settings)
      setSettings(next)
      setSavedCapacity(next.maxConcurrent)
      setNotice('Settings saved.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save settings.')
    } finally {
      setSaving(false)
    }
  }

  async function chooseFolder() {
    setError('')
    try {
      const folder = await window.fsr.chooseDirectory()
      if (folder && settings) setSettings({ ...settings, downloadDirectory: folder })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not select folder.')
    }
  }

  async function cancelTask(id: string) {
    setError('')
    try { await window.fsr.cancel(id) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not cancel download.') }
  }

  async function cancelAllTasks() {
    setError('')
    try {
      await window.fsr.cancelAll()
      setNotice('Cancelled active downloads.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not cancel downloads.')
    }
  }

  async function retryFailedTasks() {
    const failed = tasks.filter(item => item.status === 'failed')
    if (!failed.length) return
    setError(''); setNotice('')
    try {
      await window.fsr.enqueueBatch(
        failed.slice(0, 50).map(item => ({
          url: item.url,
          kind: item.kind,
          formatId: item.formatId,
          includeSubtitles: item.includeSubtitles
        }))
      )
      setNotice(`Re-queued ${Math.min(failed.length, 50)} failed item${failed.length > 1 ? 's' : ''}.`)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not retry failed downloads.')
    }
  }

  async function removeTask(id: string) {
    setError('')
    try {
      await window.fsr.removeTask(id)
      removeFromStore(id)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not remove item.')
    }
  }

  async function clearHistory() {
    setError('')
    try {
      await window.fsr.clearHistory()
      clearStoreHistory()
      setConfirmClear(false)
      setNotice('Download history cleared.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear history.')
    }
  }

  async function revealTaskFile(filePath: string) {
    setError('')
    try { await window.fsr.revealFile(filePath) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not reveal file.') }
  }

  async function openTaskFile(filePath: string) {
    setError('')
    try { await window.fsr.openFile(filePath) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open file.') }
  }

  async function openDownloadsFolder() {
    setError('')
    try { await window.fsr.openDownloads() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open downloads folder.') }
  }

  async function checkForToolUpdates() {
    setError(''); setNotice('')
    try {
      const next = await window.fsr.checkToolUpdates()
      setToolStatus(next)
      const count = (['yt-dlp', 'ffmpeg'] as const).filter(id => next.tools[id].updateAvailable).length
      if (count > 0) setNotice(`${count} engine update${count > 1 ? 's' : ''} available from official sources.`)
      else if (next.tools['yt-dlp'].error || next.tools.ffmpeg.error) setError('Could not verify one or more official update sources.')
      else setNotice('yt-dlp and FFmpeg are up to date.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check for engine updates.')
    }
  }

  async function installToolUpdates(toolId?: ToolId): Promise<boolean> {
    setError(''); setNotice('')
    try {
      const next = await window.fsr.updateTools(toolId)
      setToolStatus(next)
      const targets: ToolId[] = toolId ? [toolId] : ['yt-dlp', 'ffmpeg']
      const failed = targets.map(id => next.tools[id]).find(t => t.status === 'error' && t.error)
      if (failed?.error) {
        setError(failed.error)
        return false
      }
      setNotice(toolId ? `${next.tools[toolId].name} updated cleanly.` : 'Engines updated from official sources.')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not update engines.')
      return false
    }
  }

  async function checkForAppUpdates() {
    setError(''); setNotice('')
    try {
      const next = await window.fsr.checkAppUpdate()
      setAppUpdate(next)
      if (next.status === 'dev-mode') setNotice('App auto-update runs in the installed build.')
      else if (next.status === 'up-to-date') setNotice(`Downloader FSR v${next.currentVersion} is up to date.`)
      else if (next.status === 'downloaded') setNotice(`Downloader FSR v${next.availableVersion} is ready. Restart to update.`)
      else if (next.status === 'error' && next.error) setError(next.error)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not check for app updates.')
    }
  }

  async function restartToUpdateApp() {
    setError('')
    try { await window.fsr.installAppUpdate() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not restart to install update.') }
  }

  function navigate(nextPage: Page) {
    setPage(nextPage)
    setError('')
    setNotice('')
    setConfirmClear(false)
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark"><img src={appLogo} alt="Downloader FSR" /></div>
          <div className="brand-text">
            <div className="brand-name">Downloader <span>FSR</span></div>
            <div className="brand-sub">{t.mediaSaver}</div>
          </div>
        </div>

        <nav className="nav-list">
          <NavButton icon={<Home size={17} />} label={t.home} active={page === 'home'} onClick={() => navigate('home')} />
          <NavButton icon={<Download size={17} />} label={t.queue} count={activeTasks.length} active={page === 'downloads'} onClick={() => navigate('downloads')} />
          <NavButton icon={<History size={17} />} label={t.history} active={page === 'history'} onClick={() => navigate('history')} />
          <NavButton icon={<Settings2 size={17} />} label={t.settings} count={toolUpdateCount} active={page === 'settings'} onClick={() => navigate('settings')} />
        </nav>

        <div className="sidebar-spacer" />

        <button className="sidebar-folder-btn" onClick={() => void openDownloadsFolder()}>
          <FolderOpen size={15} />
          <span>{t.openDownloads}</span>
        </button>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div className="breadcrumb">
            <span className="crumb-root">Downloader FSR</span>
            <span className="crumb-sep">/</span>
            <strong>{pageTitle(page)}</strong>
          </div>
          <div className="top-actions">
            {appUpdate?.status === 'downloading' && (
              <button
                className="topbar-pill-btn update"
                onClick={() => navigate('settings')}
                title="Downloading application update"
              >
                <LoaderCircle className="spin" size={13} />
                <span>Updating app {Math.round(appUpdate.progress)}%</span>
              </button>
            )}
            {appUpdate?.status === 'downloaded' && (
              <button
                className="topbar-pill-btn update"
                disabled={activeTasks.length > 0}
                onClick={() => void restartToUpdateApp()}
                title={activeTasks.length > 0 ? 'Finish active downloads before restarting' : 'Restart and install new app version'}
              >
                <Download size={13} />
                <span>Restart to update (v{appUpdate.availableVersion})</span>
              </button>
            )}
            <button
              className={`topbar-pill-btn ${toolUpdateCount > 0 ? 'update' : ''}`}
              onClick={() => {
                if (toolUpdateCount > 0 || toolStatus?.updating) setShowUpdateModal(true)
                else navigate('settings')
              }}
              title="Core engine status & updates"
            >
              {toolStatus?.checking || toolStatus?.updating ? (
                <LoaderCircle className="spin" size={13} />
              ) : (
                <span className={`topbar-dot ${toolUpdateCount > 0 ? 'update' : 'ready'}`} />
              )}
              <span>
                {toolStatus?.updating
                  ? updatingTool && updatingTool.progress > 0
                    ? `Updating ${updatingTool.name} ${Math.round(updatingTool.progress)}%`
                    : `Updating ${updatingTool?.name ?? 'engines'}…`
                  : toolStatus?.checking
                    ? t.checkingUpdates
                    : toolUpdateCount > 0
                      ? `${toolUpdateCount} update${toolUpdateCount > 1 ? 's' : ''} available`
                      : t.enginesReady}
              </span>
            </button>
            <button
              className="icon-button"
              title={theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode'}
              onClick={() => setTheme(t => (t === 'light' ? 'dark' : 'light'))}
              aria-label="Toggle theme"
            >
              {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
            </button>
            <button className="icon-button" title="Help & tips" onClick={() => setShowHelpModal(true)}>
              <CircleHelp size={17} />
            </button>
          </div>
        </header>

        <div className="page-content">
          {error && (
            <div className="alert error-alert">
              <span className="alert-text">{error}</span>
              <button className="alert-close" onClick={() => setError('')} aria-label="Dismiss error"><X size={14} /></button>
            </div>
          )}
          {notice && (
            <div className="alert success-alert">
              <Check size={15} />
              <span className="alert-text">{notice}</span>
              <button className="alert-close" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={14} /></button>
            </div>
          )}

          {page === 'home' && (
            <>
              <div className="hero-banner">
                <div>
                  <h1>{t.heroTitle}</h1>
                  <p>{t.heroSub}</p>
                </div>
                <div className="platform-chips">
                  <PlatformPill name="YouTube" color="red" />
                  <PlatformPill name="Facebook" color="blue" />
                  <PlatformPill name="TikTok" color="white" />
                </div>
              </div>

              <section className="download-panel">
                {!batchMode ? (
                  <div className="url-entry">
                    <Link2 size={18} className="url-icon" />
                    <input
                      value={url}
                      onChange={e => setUrl(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !analyzing) void analyze() }}
                      placeholder={t.urlPlaceholder}
                      aria-label="Media URL"
                    />
                    {url && (
                      <button className="url-clear-btn" onClick={() => setUrl('')} title="Clear link" aria-label="Clear link">
                        <X size={15} />
                      </button>
                    )}
                    <button className="paste-button" onClick={() => void pasteFromClipboard()} type="button" title="Paste from clipboard">
                      <ClipboardPaste size={15} />
                      <span>{t.paste}</span>
                    </button>
                    <button
                      className="paste-button"
                      onClick={() => { setBatchMode(true); setMedia(null); setAnalyzedUrl(''); setError('') }}
                      type="button"
                      title="Paste multiple links at once"
                    >
                      <ListPlus size={15} />
                      <span>{t.batch}</span>
                    </button>
                    <button className="analyze-button" onClick={() => void analyze()} disabled={analyzing}>
                      {analyzing ? <LoaderCircle className="spin" size={16} /> : <Search size={15} />}
                      <span>{analyzing ? t.checking : t.checkLink}</span>
                    </button>
                  </div>
                ) : (
                  <div className="batch-panel">
                    <div className="batch-head">
                      <strong>Batch links (one URL per line, up to 50)</strong>
                      <button type="button" className="text-button" onClick={() => { setBatchMode(false); setError('') }}>
                        Single link
                      </button>
                    </div>
                    <textarea
                      className="batch-textarea"
                      rows={4}
                      value={batchText}
                      onChange={e => setBatchText(e.target.value)}
                      placeholder={'https://www.youtube.com/watch?v=...\nhttps://www.tiktok.com/@.../video/...'}
                    />
                    <div className="preview-controls" style={{ marginTop: 10 }}>
                      <div className="segmented">
                        <button className={kind === 'video' ? 'selected' : ''} onClick={() => setKind('video')}>
                          <Video size={15} /> Video (MP4)
                        </button>
                        <button className={kind === 'audio' ? 'selected' : ''} onClick={() => setKind('audio')}>
                          <Music2 size={15} /> Audio (MP3)
                        </button>
                      </div>
                      {kind === 'video' && (
                        <label className="subtitle-toggle">
                          <input type="checkbox" checked={includeSubtitles} onChange={e => setIncludeSubtitles(e.target.checked)} />
                          <span>Subtitles (.srt)</span>
                        </label>
                      )}
                      <button className="primary-button" onClick={() => void startBatchDownload()} disabled={submitting}>
                        <Download size={15} />
                        <span>{submitting ? 'Adding…' : `Add ${extractBatchLinks(batchText).length || ''} to queue`.trim()}</span>
                      </button>
                    </div>
                  </div>
                )}

                {media && !batchMode && (
                  <div className="media-preview">
                    <div className="preview-thumb">
                      {media.thumbnail ? <img src={media.thumbnail} alt="" /> : <FileVideo size={26} />}
                      <span>{media.playlistItems?.length ? `${media.playlistItems.length} videos` : formatDuration(media.duration)}</span>
                    </div>
                    <div className="preview-info">
                      <div className="preview-platform">
                        {media.platform} {media.uploader ? `· ${media.uploader}` : ''}
                      </div>
                      <strong title={media.title}>{media.title}</strong>
                      <small>
                        {media.playlistItems?.length
                          ? `Playlist · ${selectedPlaylistUrls.length} of ${media.playlistItems.length} selected`
                          : `${videoQualities.length} video ${videoQualities.length === 1 ? 'quality' : 'qualities'} available`}
                      </small>
                    </div>
                    <button className="clear-preview" onClick={() => { setMedia(null); setAnalyzedUrl(''); setSelectedPlaylistUrls([]) }} title="Close preview" aria-label="Close preview">
                      <X size={16} />
                    </button>

                    {media.playlistItems && media.playlistItems.length > 0 && (
                      <div className="playlist-box">
                        <div className="playlist-actions">
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setSelectedPlaylistUrls(media.playlistItems!.map(i => i.url))}
                          >
                            Select all
                          </button>
                          <button
                            type="button"
                            className="text-button"
                            onClick={() => setSelectedPlaylistUrls([])}
                          >
                            Deselect all
                          </button>
                        </div>
                        <div className="playlist-list">
                          {media.playlistItems.map((item, idx) => {
                            const checked = selectedPlaylistUrls.includes(item.url)
                            return (
                              <label className="playlist-item" key={`${item.url}-${idx}`}>
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={e => {
                                    setSelectedPlaylistUrls(prev =>
                                      e.target.checked ? [...prev, item.url] : prev.filter(u => u !== item.url)
                                    )
                                  }}
                                />
                                <span className="playlist-index">{idx + 1}.</span>
                                <span className="playlist-title" title={item.title}>{item.title}</span>
                                <span className="playlist-dur">{formatDuration(item.duration)}</span>
                              </label>
                            )
                          })}
                        </div>
                      </div>
                    )}

                    <div className="preview-controls">
                      <div className="segmented">
                        <button className={kind === 'video' ? 'selected' : ''} onClick={() => setKind('video')}>
                          <Video size={15} /> Video (MP4)
                        </button>
                        <button className={kind === 'audio' ? 'selected' : ''} onClick={() => setKind('audio')}>
                          <Music2 size={15} /> Audio (MP3)
                        </button>
                      </div>
                      {kind === 'video' && !media.playlistItems?.length ? (
                        <label className="format-select">
                          <span>QUALITY</span>
                          <select value={selectedFormat} onChange={e => setSelectedFormat(e.target.value)}>
                            <option value="best">Best available (Auto)</option>
                            {videoQualities.map(({ format: f, label }, idx) => {
                              const size = formatBytes(f.filesize)
                              return (
                                <option key={`${f.formatId}-${idx}`} value={f.formatId}>
                                  {label} · MP4{size ? ` · ~${size}` : ''}
                                </option>
                              )
                            })}
                          </select>
                          <ChevronDown size={15} />
                        </label>
                      ) : kind === 'audio' ? (
                        <div className="audio-format">
                          <FileAudio size={15} />
                          <span>MP3 · Best audio quality</span>
                        </div>
                      ) : (
                        <div className="audio-format">
                          <Video size={15} />
                          <span>MP4 · Best quality (Auto)</span>
                        </div>
                      )}
                      {kind === 'video' && (media.hasSubtitles || Boolean(media.playlistItems?.length)) && (
                        <label className="subtitle-toggle" title="Download English/Khmer subtitles if available">
                          <input type="checkbox" checked={includeSubtitles} onChange={e => setIncludeSubtitles(e.target.checked)} />
                          <span>Subtitles (.srt)</span>
                        </label>
                      )}
                      <button className="primary-button" onClick={() => void startDownload()} disabled={submitting}>
                        <Download size={15} />
                        <span>
                          {submitting
                            ? t.adding
                            : media.playlistItems?.length
                              ? `${t.download} (${selectedPlaylistUrls.length})`
                              : t.download}
                        </span>
                      </button>
                    </div>
                  </div>
                )}
              </section>

              <div className="stats-grid">
                <StatCard icon={<Download size={16} />} label={t.activeNow} value={String(activeTasks.length)} onClick={() => navigate('downloads')} />
                <StatCard icon={<Check size={16} />} label={t.completed} value={String(completedCount)} onClick={() => navigate('history')} />
                <StatCard icon={<Gauge size={16} />} label={t.maxParallel} value={`${savedCapacity}`} onClick={() => navigate('settings')} />
              </div>

              <div className="section-heading">
                <div>
                  <h3>{t.recentDownloads}</h3>
                </div>
                <button className="text-button" onClick={() => navigate('history')}>
                  {t.viewAll} <ExternalLink size={13} />
                </button>
              </div>
              <TaskList
                tasks={recentTasks}
                onCancel={id => void cancelTask(id)}
                onOpen={path => void openTaskFile(path)}
                onReveal={path => void revealTaskFile(path)}
                onRetry={task => void retryTask(task)}
                emptyText={t.emptyRecent}
              />
            </>
          )}

          {page === 'downloads' && (
            <>
              <PageHeader title={t.queueTitle} subtitle={t.queueSub} />
              <div className="queue-summary">
                <div><span className="summary-dot active-dot" /> {activeTasks.length} {t.activeNow}</div>
                <div><span className="summary-dot done-dot" /> {completedCount} {t.completed}</div>
                <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 10 }}>
                  {activeTasks.length > 0 && (
                    <button className="secondary-button" onClick={() => void cancelAllTasks()}>
                      <X size={14} /> {t.cancelAll}
                    </button>
                  )}
                  <button className="text-button" onClick={() => navigate('home')}><Plus size={15} /> {t.newDownload}</button>
                </div>
              </div>
              <TaskList
                tasks={activeTasks}
                onCancel={id => void cancelTask(id)}
                onOpen={path => void openTaskFile(path)}
                onReveal={path => void revealTaskFile(path)}
                onRetry={task => void retryTask(task)}
                emptyText={t.emptyQueue}
              />
            </>
          )}

          {page === 'history' && (
            <>
              <PageHeader title={t.historyTitle} subtitle={t.historySub} />
              <div className="history-toolbar">
                <label className="history-search">
                  <Search size={14} />
                  <input
                    value={historyQuery}
                    onChange={e => setHistoryQuery(e.target.value)}
                    placeholder={t.filterPlaceholder}
                    aria-label="Filter history"
                  />
                  {historyQuery && (
                    <button type="button" className="url-clear-btn" onClick={() => setHistoryQuery('')} aria-label="Clear filter">
                      <X size={13} />
                    </button>
                  )}
                </label>
                {tasks.some(tItem => tItem.status === 'failed') && (
                  <button className="secondary-button" onClick={() => void retryFailedTasks()}>
                    <RotateCcw size={14} /> {t.retryFailed}
                  </button>
                )}
                {tasks.some(tItem => ['completed', 'failed', 'cancelled'].includes(tItem.status)) && (
                  confirmClear ? (
                    <div className="clear-confirm-group">
                      <button className="danger-button" onClick={() => void clearHistory()}>
                        <Trash2 size={14} /> {t.confirmClear}
                      </button>
                      <button className="secondary-button" onClick={() => setConfirmClear(false)}>{t.cancel}</button>
                    </div>
                  ) : (
                    <button className="secondary-button" onClick={() => setConfirmClear(true)}>
                      <Trash2 size={14} /> {t.clearHistory}
                    </button>
                  )
                )}
              </div>
              <TaskList
                tasks={historyTasks}
                onCancel={id => void cancelTask(id)}
                onOpen={path => void openTaskFile(path)}
                onReveal={path => void revealTaskFile(path)}
                onRetry={task => void retryTask(task)}
                onRemove={id => void removeTask(id)}
                emptyText={historyQuery ? t.noMatches : t.emptyHistory}
              />
            </>
          )}

          {page === 'settings' && (
            <>
              <PageHeader title={t.settingsTitle} subtitle={t.settingsSub} />
              {settings && (
                <div className="settings-card">
                  <div className="settings-section">
                    <div className="settings-icon"><FolderOpen size={17} /></div>
                    <div className="settings-copy">
                      <h3>Download folder</h3>
                      <p>All saved videos and MP3 audio are stored here.</p>
                      <div className="folder-picker">
                        <span title={settings.downloadDirectory}>{settings.downloadDirectory}</span>
                        <button className="secondary-button" onClick={() => void chooseFolder()}>
                          Browse <FolderOpen size={14} />
                        </button>
                        <button className="secondary-button" onClick={() => void openDownloadsFolder()}>
                          Open <ExternalLink size={14} />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><SlidersHorizontal size={17} /></div>
                    <div className="settings-copy">
                      <h3>Parallel downloads</h3>
                      <p>How many items can download at the same time.</p>
                      <div className="option-row">
                        {[1, 2, 3, 4].map(n => (
                          <button
                            key={n}
                            className={`number-option ${settings.maxConcurrent === n ? 'chosen' : ''}`}
                            onClick={() => setSettings({ ...settings, maxConcurrent: n })}
                          >
                            {n}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Download size={17} /></div>
                    <div className="settings-copy">
                      <h3>Default format</h3>
                      <p>Default selection when checking a new link.</p>
                      <div className="segmented settings-segment">
                        <button className={settings.defaultKind === 'video' ? 'selected' : ''} onClick={() => setSettings({ ...settings, defaultKind: 'video' })}>
                          <Video size={15} /> Video (MP4)
                        </button>
                        <button className={settings.defaultKind === 'audio' ? 'selected' : ''} onClick={() => setSettings({ ...settings, defaultKind: 'audio' })}>
                          <Music2 size={15} /> Audio (MP3)
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon">{theme === 'light' ? <Sun size={17} /> : <Moon size={17} />}</div>
                    <div className="settings-copy">
                      <h3>{t.appearance}</h3>
                      <p>{t.appearanceSub}</p>
                      <div className="segmented settings-segment">
                        <button type="button" className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}>
                          <Sun size={15} /> Light
                        </button>
                        <button type="button" className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}>
                          <Moon size={15} /> Dark
                        </button>
                      </div>
                      <h3 style={{ marginTop: 14 }}>{t.language}</h3>
                      <p>{t.languageSub}</p>
                      <div className="segmented settings-segment">
                        <button type="button" className={lang === 'en' ? 'selected' : ''} onClick={() => setLang('en')}>
                          English
                        </button>
                        <button type="button" className={lang === 'km' ? 'selected' : ''} onClick={() => setLang('km')}>
                          ភាសាខ្មែរ
                        </button>
                      </div>
                      <label className="auto-update-toggle" style={{ marginTop: 12, marginBottom: 0 }}>
                        <input
                          type="checkbox"
                          checked={settings.minimizeToTray}
                          onChange={e => setSettings({ ...settings, minimizeToTray: e.target.checked })}
                        />
                        <span>Keep running in System Tray when window is closed</span>
                      </label>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Cpu size={17} /></div>
                    <div className="settings-copy">
                      <h3>Core engines (yt-dlp &amp; FFmpeg)</h3>
                      <p>Checked against official GitHub and gyan.dev releases with SHA-256 verification. Updated files are saved locally in user data.</p>
                      <label className="auto-update-toggle">
                        <input
                          type="checkbox"
                          checked={settings.autoUpdateTools}
                          onChange={e => setSettings({ ...settings, autoUpdateTools: e.target.checked })}
                        />
                        <span>Automatically check &amp; install official updates on startup</span>
                      </label>
                      {toolStatus && (
                        <div className="engine-grid">
                          {(['yt-dlp', 'ffmpeg'] as const).map(id => {
                            const tool = toolStatus.tools[id]
                            const busy = toolStatus.checking || toolStatus.updating || tool.status === 'updating'
                            return (
                              <div className="engine-card" key={id}>
                                <div className="engine-card-head">
                                  <strong>{tool.name}</strong>
                                  <span className={`engine-badge ${tool.status}`}>
                                    {toolStateLabel(tool.status, tool.progress)}
                                  </span>
                                </div>
                                <div className="engine-meta">
                                  <span>Installed: <b>{tool.installedVersion ?? 'Not found'}</b></span>
                                  <span>Source: {sourceLabel(tool.source)}</span>
                                  {tool.latestVersion && <span>Official latest: <b>{tool.latestVersion}</b></span>}
                                </div>
                                {tool.status === 'updating' && (
                                  <div className="progress-track">
                                    <div
                                      className={`progress-fill ${tool.progress <= 0 ? 'indeterminate' : ''}`}
                                      style={{ width: tool.progress <= 0 ? '35%' : `${tool.progress}%` }}
                                    />
                                  </div>
                                )}
                                {tool.error && <div className="engine-error">{tool.error}</div>}
                                {(tool.updateAvailable || tool.source === 'missing') && (
                                  <button
                                    type="button"
                                    className="secondary-button engine-update-btn"
                                    disabled={busy || activeTasks.length > 0}
                                    onClick={() => void installToolUpdates(id)}
                                  >
                                    {tool.status === 'updating' ? <LoaderCircle className="spin" size={13} /> : <Download size={13} />}
                                    <span>{tool.source === 'missing' ? `Install ${tool.name}` : `Update to ${tool.latestVersion ?? 'latest'}`}</span>
                                  </button>
                                )}
                              </div>
                            )
                          })}
                        </div>
                      )}
                      <div className="engine-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={Boolean(toolStatus?.checking || toolStatus?.updating)}
                          onClick={() => void checkForToolUpdates()}
                        >
                          <RefreshCw className={toolStatus?.checking ? 'spin' : ''} size={14} />
                          <span>{toolStatus?.checking ? 'Checking official web…' : 'Check for updates'}</span>
                        </button>
                        {toolUpdateCount > 0 && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={Boolean(toolStatus?.checking || toolStatus?.updating || activeTasks.length > 0)}
                            onClick={() => void installToolUpdates()}
                          >
                            {toolStatus?.updating ? <LoaderCircle className="spin" size={14} /> : <Download size={14} />}
                            <span>{toolStatus?.updating ? 'Updating…' : `Update ${toolUpdateCount === 2 ? 'all' : 'available'}`}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Download size={17} /></div>
                    <div className="settings-copy">
                      <h3>Downloader FSR application</h3>
                      <p>
                        Installed version <strong>v{appUpdate?.currentVersion ?? '1.0.0'}</strong>. Checks GitHub Releases (<code>nhemchan98/Downloader-FSR</code>) and downloads updates automatically.
                      </p>
                      {appUpdate && (
                        <div className="engine-card" style={{ marginBottom: 12 }}>
                          <div className="engine-card-head">
                            <strong>App updater</strong>
                            <span className={`engine-badge ${appUpdate.status === 'downloaded' || appUpdate.status === 'up-to-date' ? 'up-to-date' : appUpdate.status === 'error' ? 'error' : appUpdate.status === 'checking' || appUpdate.status === 'downloading' ? 'updating' : ''}`}>
                              {appStateLabel(appUpdate.status, appUpdate.progress)}
                            </span>
                          </div>
                          <div className="engine-meta">
                            <span>Current: <b>v{appUpdate.currentVersion}</b></span>
                            {appUpdate.availableVersion && <span>Latest: <b>v{appUpdate.availableVersion}</b></span>}
                          </div>
                          {appUpdate.status === 'downloading' && (
                            <div className="progress-track">
                              <div
                                className={`progress-fill ${appUpdate.progress <= 0 ? 'indeterminate' : ''}`}
                                style={{ width: appUpdate.progress <= 0 ? '35%' : `${appUpdate.progress}%` }}
                              />
                            </div>
                          )}
                          {appUpdate.error && <div className="engine-error">{appUpdate.error}</div>}
                        </div>
                      )}
                      <div className="engine-actions">
                        <button
                          type="button"
                          className="secondary-button"
                          disabled={appUpdate?.status === 'checking' || appUpdate?.status === 'downloading'}
                          onClick={() => void checkForAppUpdates()}
                        >
                          <RefreshCw className={appUpdate?.status === 'checking' ? 'spin' : ''} size={14} />
                          <span>{appUpdate?.status === 'checking' ? 'Checking GitHub…' : 'Check for app updates'}</span>
                        </button>
                        {appUpdate?.status === 'downloaded' && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={activeTasks.length > 0}
                            onClick={() => void restartToUpdateApp()}
                          >
                            <Download size={14} />
                            <span>Restart &amp; Update (v{appUpdate.availableVersion})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="settings-footer">
                    <div className="settings-note">
                      <ShieldCheck size={15} /> Stored locally on this device
                    </div>
                    <button className="primary-button" onClick={() => void saveSettings()} disabled={saving}>
                      {saving ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}
                      <span>{saving ? 'Saving…' : 'Save changes'}</span>
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </main>

      {showHelpModal && (
        <div className="modal-backdrop" onClick={() => setShowHelpModal(false)}>
          <div className="help-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Help">
            <div className="modal-header">
              <div className="modal-title">
                <img src={appLogo} alt="" />
                <div>
                  <strong>Downloader FSR</strong>
                  <span>Quick guide</span>
                </div>
              </div>
              <button className="icon-button small" onClick={() => setShowHelpModal(false)} aria-label="Close help"><X size={15} /></button>
            </div>
            <ul className="help-list">
              <li><strong>Supported links:</strong> HTTPS links from YouTube, Facebook, and TikTok.</li>
              <li><strong>Fast workflow:</strong> Click <em>Paste</em> (or press <code>Enter</code>) to check a link, choose Video or MP3, then click <em>Download</em>.</li>
              <li><strong>Requirements:</strong> Uses local <code>yt-dlp</code> and <code>FFmpeg</code> (no account login required).</li>
            </ul>
            <div className="modal-footer">
              <button className="secondary-button" onClick={() => void openDownloadsFolder()}>
                <FolderOpen size={14} /> Open downloads folder
              </button>
              <button className="primary-button" onClick={() => setShowHelpModal(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}

      {showUpdateModal && toolStatus && (
        <div className="modal-backdrop" onClick={() => { if (!toolStatus.updating) setShowUpdateModal(false) }}>
          <div className="help-modal update-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Engine updates available">
            <div className="modal-header">
              <div className="modal-title">
                <div className="update-modal-icon"><Download size={18} /></div>
                <div>
                  <strong>Updates available</strong>
                  <span>New official engine release found</span>
                </div>
              </div>
              {!toolStatus.updating && (
                <button className="icon-button small" onClick={() => setShowUpdateModal(false)} aria-label="Close update prompt">
                  <X size={15} />
                </button>
              )}
            </div>

            <div className="update-modal-list">
              {(['yt-dlp', 'ffmpeg'] as const)
                .map(id => toolStatus.tools[id])
                .filter(tool => tool.updateAvailable || tool.status === 'updating')
                .map(tool => (
                  <div className="update-modal-item" key={tool.id}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <strong>{tool.name}</strong>
                      <div className="update-modal-versions">
                        <span>{tool.installedVersion ?? 'Not installed'}</span>
                        <span>→</span>
                        <b>{tool.latestVersion ?? 'Latest'}</b>
                      </div>
                      {tool.status === 'updating' && (
                        <div className="progress-track">
                          <div
                            className={`progress-fill ${tool.progress <= 0 ? 'indeterminate' : ''}`}
                            style={{ width: tool.progress <= 0 ? '35%' : `${tool.progress}%` }}
                          />
                        </div>
                      )}
                      {tool.error && <div className="engine-error">{tool.error}</div>}
                    </div>
                    <span className={`engine-badge ${tool.status}`}>{toolStateLabel(tool.status, tool.progress)}</span>
                  </div>
                ))}
            </div>

            <p className="update-modal-note">
              <ShieldCheck size={14} />
              <span>Downloaded from official GitHub / gyan.dev releases and verified with SHA-256.</span>
            </p>
            {activeTasks.length > 0 && (
              <div className="engine-error">Finish or cancel active downloads before updating.</div>
            )}

            <div className="modal-footer">
              <button
                type="button"
                className="secondary-button"
                disabled={toolStatus.updating}
                onClick={() => setShowUpdateModal(false)}
              >
                Later
              </button>
              <button
                type="button"
                className="primary-button"
                disabled={toolStatus.updating || activeTasks.length > 0}
                onClick={() => {
                  void installToolUpdates().then(ok => {
                    if (ok) setShowUpdateModal(false)
                  })
                }}
              >
                {toolStatus.updating ? <LoaderCircle className="spin" size={14} /> : <Download size={14} />}
                <span>{toolStatus.updating ? 'Updating…' : 'Update now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function pageTitle(page: Page) {
  return ({ home: 'Home', downloads: 'Queue', history: 'History', settings: 'Settings' })[page]
}

function extractBatchLinks(raw: string): string[] {
  const seen = new Set<string>()
  const links: string[] = []
  for (const part of raw.split(/\s+/)) {
    const trimmed = part.trim()
    if (!trimmed.startsWith('https://')) continue
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      links.push(trimmed)
    }
    if (links.length >= 50) break
  }
  return links
}

function parseVideoHeight(f: MediaFormat): number {
  const dim = f.resolution.match(/\d+\s*x\s*(\d+)/i)
  if (dim) return Number.parseInt(dim[1], 10)
  const p = `${f.resolution} ${f.note}`.match(/(\d{3,4})p\b/i)
  return p ? Number.parseInt(p[1], 10) : 0
}

function qualityLabel(height: number): string {
  if (height >= 2160) return `${height}p (4K)`
  if (height >= 1440) return `${height}p (2K)`
  if (height >= 1080) return `${height}p (Full HD)`
  if (height >= 720) return `${height}p (HD)`
  return `${height}p`
}

function sourceLabel(source: ToolSource) {
  return ({ userData: 'Updated locally', bundled: 'Bundled', path: 'System PATH', missing: 'Missing' })[source]
}

function toolStateLabel(status: ToolUpdateSnapshot['tools']['yt-dlp']['status'], progress = 0) {
  if (status === 'updating') return progress > 0 ? `Updating ${Math.round(progress)}%` : 'Updating…'
  return ({
    idle: 'Ready',
    checking: 'Checking…',
    'up-to-date': 'Up to date',
    'update-available': 'Update available',
    updating: 'Updating…',
    updated: 'Updated',
    error: 'Failed'
  })[status]
}

function appStateLabel(status: AppUpdateInfo['status'], progress: number) {
  if (status === 'downloading') return `Downloading ${Math.round(progress)}%`
  return ({
    idle: 'Ready',
    checking: 'Checking…',
    available: 'Update available',
    downloading: 'Downloading…',
    downloaded: 'Ready to install',
    'up-to-date': 'Up to date',
    error: 'Failed',
    'dev-mode': 'Dev mode'
  })[status]
}

function NavButton({ icon, label, active, count, onClick }: { icon: React.ReactNode; label: string; active: boolean; count?: number; onClick: () => void }) {
  return (
    <button className={`nav-button ${active ? 'active' : ''}`} onClick={onClick}>
      {icon}
      <span>{label}</span>
      {count ? <b>{count}</b> : null}
    </button>
  )
}

function PlatformPill({ name, color }: { name: string; color: string }) {
  return <span className={`platform-pill ${color}`}><i />{name}</span>
}

function StatCard({ icon, label, value, onClick }: { icon: React.ReactNode; label: string; value: string; onClick: () => void }) {
  return (
    <button className="stat-card" onClick={onClick} type="button">
      <div className="stat-icon">{icon}</div>
      <div className="stat-copy">
        <div className="stat-value">{value}</div>
        <div className="stat-label">{label}</div>
      </div>
    </button>
  )
}

function PageHeader({ title, subtitle }: { title: string; subtitle: string }) {
  return (
    <div className="simple-page-heading">
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  )
}

function TaskList({
  tasks,
  onCancel,
  onOpen,
  onReveal,
  onRetry,
  onRemove,
  emptyText
}: {
  tasks: DownloadTask[]
  onCancel: (id: string) => void
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onRetry: (task: DownloadTask) => void
  onRemove?: (id: string) => void
  emptyText: string
}) {
  if (!tasks.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><Download size={20} /></div>
        <strong>No downloads here yet</strong>
        <p>{emptyText}</p>
      </div>
    )
  }

  return (
    <div className="task-list">
      {tasks.map(task => {
        const downloaded = formatBytes(task.downloadedBytes)
        const total = formatBytes(task.totalBytes)
        const isActive = ['queued', 'analyzing', 'downloading'].includes(task.status)
        const canRetry = task.status === 'failed' || task.status === 'cancelled'
        return (
          <div className="task-row" key={task.id}>
            <div className={`task-file-icon ${task.kind}`}>
              {task.kind === 'audio' ? <FileAudio size={18} /> : <FileVideo size={18} />}
            </div>
            <div className="task-main">
              <div className="task-title-line">
                <strong title={task.title}>{task.title}</strong>
                <span className={`status-pill ${task.status}`}>
                  {task.status === 'downloading' && <span className="mini-pulse" />}
                  {statusLabel[task.status]}
                </span>
              </div>
              <div className="task-meta">
                <span>{task.platform}</span>
                <i />
                <span>{task.kind === 'audio' ? 'MP3' : 'MP4'}</span>
                {task.status === 'downloading' && (
                  <>
                    {downloaded && <><i /><span>{total ? `${downloaded} / ${total}` : downloaded}</span></>}
                    {task.speed && <><i /><span>{task.speed}</span></>}
                    {task.eta && <><i /><span>ETA {task.eta}</span></>}
                  </>
                )}
                {task.filePath && <><i /><span>{task.filePath.split(/[\\/]/).pop()}</span></>}
              </div>
              {isActive && (
                <div className="progress-track">
                  <div
                    className={`progress-fill ${task.status === 'analyzing' ? 'indeterminate' : ''}`}
                    style={{ width: task.status === 'analyzing' ? '35%' : `${task.progress}%` }}
                  />
                </div>
              )}
              {task.error && <div className="task-error">{task.error}</div>}
            </div>
            <div className="task-percent">
              {task.status === 'completed' ? <Check size={16} /> : `${Math.round(task.progress)}%`}
            </div>
            <div className="task-actions">
              {task.status === 'completed' && task.filePath && (
                <button className="icon-button small" title="Play / open file" onClick={() => onOpen(task.filePath!)}>
                  <Play size={14} />
                </button>
              )}
              {task.filePath && (
                <button className="icon-button small" title="Show in folder" onClick={() => onReveal(task.filePath!)}>
                  <FolderOpen size={15} />
                </button>
              )}
              {canRetry && (
                <button className="icon-button small" title="Retry download" onClick={() => onRetry(task)}>
                  <RotateCcw size={15} />
                </button>
              )}
              {!isActive && onRemove && (
                <button className="icon-button small danger-hover" title="Remove from history" onClick={() => onRemove(task.id)}>
                  <Trash2 size={14} />
                </button>
              )}
              {isActive && (
                <button className="icon-button small danger-hover" title="Cancel download" onClick={() => onCancel(task.id)}>
                  <X size={15} />
                </button>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}
