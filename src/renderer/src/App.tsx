import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, Bell, Check, ChevronDown, CircleHelp, ClipboardPaste, Cpu, Download, ExternalLink,
  FileAudio, FileVideo, FolderOpen, Heart, History, Link2, ListVideo, LoaderCircle, MessageCircle, Monitor, Moon, Music2,
  Pause, Play, Plus, RefreshCw, RotateCcw, Search, Send, Settings2, ShieldCheck,
  SlidersHorizontal, Square, Sun, Trash2, Video, X
} from 'lucide-react'
import type { AppSettings, AppUpdateInfo, DownloadTask, MediaFormat, MediaInfo, MediaKind, SupportLinkTarget, ToolId, ToolSource, ToolUpdateSnapshot } from '../../shared/contracts'
import { ConfirmDialog } from './components/ConfirmDialog'
import { TaskList } from './components/TaskList'
import { formatVersionNotice, translations, type Lang } from './i18n'
import { useDownloadStore } from './stores/download-store'
import appLogo from './assets/logo.png'

type Page = 'home' | 'downloads' | 'history' | 'settings'
type ThemeMode = 'light' | 'dark' | 'system'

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

export default function App() {
  const [page, setPage] = useState<Page>('home')
  const [url, setUrl] = useState('')
  const [analyzedUrl, setAnalyzedUrl] = useState('')
  const [kind, setKind] = useState<MediaKind>('video')
  const [media, setMedia] = useState<MediaInfo | null>(null)
  const [selectedFormat, setSelectedFormat] = useState('best')
  const [includeSubtitles, setIncludeSubtitles] = useState(false)
  const [batchText, setBatchText] = useState('')
  const [selectedPlaylistUrls, setSelectedPlaylistUrls] = useState<string[]>([])
  const [analyzing, setAnalyzing] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [showHelpModal, setShowHelpModal] = useState(false)
  const [showSupportModal, setShowSupportModal] = useState(false)
  const [showUpdateModal, setShowUpdateModal] = useState(false)
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmCancelAll, setConfirmCancelAll] = useState(false)
  const [settings, setSettings] = useState<AppSettings | null>(null)
  const [saving, setSaving] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [historyQuery, setHistoryQuery] = useState('')
  const [platformFilter, setPlatformFilter] = useState<'all' | 'YouTube' | 'Facebook' | 'TikTok'>('all')
  const [formatFilter, setFormatFilter] = useState<'all' | 'video' | 'audio'>('all')
  const [statusFilter, setStatusFilter] = useState<'all' | 'completed' | 'failed' | 'cancelled'>('all')
  const [toolStatus, setToolStatus] = useState<ToolUpdateSnapshot | null>(null)
  const [appUpdate, setAppUpdate] = useState<AppUpdateInfo | null>(null)
  const [theme, setTheme] = useState<ThemeMode>(() => {
    try {
      const saved = localStorage.getItem('fsr:theme')
      return saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'dark'
    } catch {
      return 'dark'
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
  const urlInputRef = useRef<HTMLInputElement>(null)
  const tasks = useDownloadStore(s => s.tasks)
  const setTasks = useDownloadStore(s => s.setTasks)
  const upsert = useDownloadStore(s => s.upsert)
  const removeFromStore = useDownloadStore(s => s.remove)
  const clearStoreHistory = useDownloadStore(s => s.clearHistory)
  const clearStoreCompleted = useDownloadStore(s => s.clearCompleted)

  useEffect(() => {
    const unsubscribeTasks = window.fsr.onTaskUpdate(upsert)
    const unsubscribeTools = window.fsr.onToolUpdate(setToolStatus)
    const unsubscribeApp = window.fsr.onAppUpdate(setAppUpdate)
    window.fsr.getTasks().then(setTasks).catch(e => setError(e instanceof Error ? e.message : 'Could not load tasks.'))
    window.fsr.getSettings().then(value => {
      setSettings(value)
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
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = (mode: ThemeMode, withGuard: boolean) => {
      const resolved = mode === 'system' ? (mediaQuery.matches ? 'dark' : 'light') : mode
      if (withGuard) root.classList.add('theme-switching')
      root.dataset.theme = resolved
      if (withGuard) {
        void root.offsetHeight
        requestAnimationFrame(() => requestAnimationFrame(() => root.classList.remove('theme-switching')))
      }
    }

    const switched = prevThemeRef.current !== theme
    prevThemeRef.current = theme
    applyTheme(theme, switched)
    try { localStorage.setItem('fsr:theme', theme) } catch {}

    const onSystemChange = () => {
      if (theme === 'system') applyTheme('system', true)
    }
    mediaQuery.addEventListener('change', onSystemChange)
    return () => {
      mediaQuery.removeEventListener('change', onSystemChange)
      root.classList.remove('theme-switching')
    }
  }, [theme])

  useEffect(() => {
    document.documentElement.dataset.lang = lang
    document.documentElement.lang = lang
    try { localStorage.setItem('fsr:lang', lang) } catch {}
  }, [lang])

  useEffect(() => {
    if (!showHelpModal && !showSupportModal && !showUpdateModal && !confirmClear && !confirmCancelAll) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (showHelpModal) setShowHelpModal(false)
      if (showSupportModal) setShowSupportModal(false)
      if (confirmClear) setConfirmClear(false)
      if (confirmCancelAll) setConfirmCancelAll(false)
      if (showUpdateModal && !toolStatus?.updating) setShowUpdateModal(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [showHelpModal, showSupportModal, showUpdateModal, confirmClear, confirmCancelAll, toolStatus?.updating])

  const queueTasks = useMemo(() => tasks.filter(x => ['queued', 'analyzing', 'downloading', 'paused'].includes(x.status)), [tasks])
  const runningTasks = useMemo(() => tasks.filter(x => ['queued', 'analyzing', 'downloading'].includes(x.status)), [tasks])
  const pausedTasks = useMemo(() => tasks.filter(x => x.status === 'paused'), [tasks])
  const pendingCount = useMemo(() => tasks.filter(x => x.status === 'queued').length, [tasks])
  const completedCount = useMemo(() => tasks.filter(x => x.status === 'completed').length, [tasks])
  const overallProgress = useMemo(() => {
    if (!queueTasks.length) return 0
    return Math.round(queueTasks.reduce((acc, item) => acc + item.progress, 0) / queueTasks.length)
  }, [queueTasks])
  const activeSpeed = useMemo(() => {
    const downloading = tasks.find(x => x.status === 'downloading' && x.speed)
    return downloading?.speed || '—'
  }, [tasks])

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
    return tasks.filter(item => {
      if (!['completed', 'failed', 'cancelled'].includes(item.status)) return false
      if (platformFilter !== 'all' && item.platform !== platformFilter) return false
      if (formatFilter !== 'all' && item.kind !== formatFilter) return false
      if (statusFilter !== 'all' && item.status !== statusFilter) return false
      if (!q) return true
      const fileName = item.filePath?.split(/[\\/]/).pop()?.toLowerCase() ?? ''
      return item.title.toLowerCase().includes(q) || fileName.includes(q) || item.platform.toLowerCase().includes(q) || item.kind.toLowerCase().includes(q)
    })
  }, [tasks, historyQuery, platformFilter, formatFilter, statusFilter])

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
        setBatchText(lines.join('\n'))
        setMedia(null)
        setAnalyzedUrl('')
        return
      }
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
    if (!targetUrl) { setError('Paste a video or playlist URL first.'); return }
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

  async function pauseTask(id: string) {
    setError('')
    try { await window.fsr.pause(id) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not pause download.') }
  }

  async function resumeTask(id: string) {
    setError('')
    try { await window.fsr.resume(id) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not resume download.') }
  }

  async function pauseAllTasks() {
    setError('')
    try { await window.fsr.pauseAll() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not pause downloads.') }
  }

  async function resumeAllTasks() {
    setError('')
    try { await window.fsr.resumeAll() }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not resume downloads.') }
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
      setConfirmCancelAll(false)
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

  async function clearCompletedTasks() {
    setError('')
    try {
      await window.fsr.clearCompleted()
      clearStoreCompleted()
      setNotice('Cleared completed downloads from history.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not clear completed items.')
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

  async function copyTaskLink(taskUrl: string) {
    setError('')
    try {
      await navigator.clipboard.writeText(taskUrl)
      setNotice('Link copied to clipboard.')
    } catch {
      setError('Could not copy link.')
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

  async function openSupport(target: SupportLinkTarget) {
    setError('')
    try { await window.fsr.openSupportLink(target) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not open link.') }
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
      const failed = targets.map(id => next.tools[id]).find(item => item.status === 'error' && item.error)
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
      else if (next.status === 'up-to-date') setNotice(formatVersionNotice(t.latestVersionNotice, next.currentVersion))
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
    setConfirmCancelAll(false)
  }

  function cycleTheme() {
    setTheme(prev => (prev === 'light' ? 'dark' : prev === 'dark' ? 'system' : 'light'))
  }

  return (
    <div className="rosi-shell">
      <header className="rosi-topbar">
        <div className="rosi-topbar-left">
          <button
            type="button"
            className={`rosi-icon-btn ${page === 'settings' ? 'active' : ''}`}
            onClick={() => navigate(page === 'settings' ? 'home' : 'settings')}
            title={t.settings}
            aria-label={t.settings}
          >
            <Settings2 size={17} strokeWidth={1.8} />
            {toolUpdateCount > 0 && <span className="rosi-badge-dot">{toolUpdateCount}</span>}
          </button>
          <button
            type="button"
            className={`rosi-icon-btn ${page === 'downloads' ? 'active' : ''}`}
            onClick={() => navigate(page === 'downloads' ? 'home' : 'downloads')}
            title={t.queue}
            aria-label={t.queue}
          >
            <Download size={17} strokeWidth={1.8} />
            {queueTasks.length > 0 && <span className="rosi-badge-dot">{queueTasks.length}</span>}
          </button>
          <button
            type="button"
            className={`rosi-icon-btn ${page === 'history' ? 'active' : ''}`}
            onClick={() => navigate(page === 'history' ? 'home' : 'history')}
            title={t.history}
            aria-label={t.history}
          >
            <History size={17} strokeWidth={1.8} />
          </button>
          <button
            type="button"
            className="rosi-icon-btn"
            onClick={() => void openDownloadsFolder()}
            title={t.openDownloads}
            aria-label={t.openDownloads}
          >
            <FolderOpen size={17} strokeWidth={1.8} />
          </button>
        </div>

        <button type="button" className="rosi-brand" onClick={() => navigate('home')} title={t.home}>
          <img src={appLogo} alt="Downloader FSR" />
          <div>Downloader <span>FSR</span></div>
        </button>

        <div className="rosi-topbar-right">
          {appUpdate?.status === 'downloading' && (
            <button className="topbar-pill-btn update" onClick={() => navigate('settings')} title="Downloading application update">
              <LoaderCircle className="spin" size={14} strokeWidth={1.8} />
              <span>{Math.round(appUpdate.progress)}%</span>
            </button>
          )}
          {appUpdate?.status === 'downloaded' && (
            <button
              className="topbar-pill-btn update"
              disabled={runningTasks.length > 0}
              onClick={() => void restartToUpdateApp()}
              title={runningTasks.length > 0 ? 'Finish active downloads before restarting' : 'Restart and install new app version'}
            >
              <Download size={14} strokeWidth={1.8} />
              <span>v{appUpdate.availableVersion}</span>
            </button>
          )}
          {(toolStatus?.checking || toolStatus?.updating || toolUpdateCount > 0) && (
            <button
              className={`topbar-pill-btn ${toolUpdateCount > 0 ? 'update' : ''}`}
              onClick={() => setShowUpdateModal(true)}
              title="Download engine status & updates"
            >
              {toolStatus?.checking || toolStatus?.updating ? (
                <LoaderCircle className="spin" size={14} strokeWidth={1.8} />
              ) : (
                <span className="topbar-dot update" />
              )}
              <span>
                {toolStatus?.updating
                  ? updatingTool && updatingTool.progress > 0
                    ? `${Math.round(updatingTool.progress)}%`
                    : 'Updating…'
                  : toolStatus?.checking
                    ? t.checkingUpdates
                    : `${toolUpdateCount} update${toolUpdateCount > 1 ? 's' : ''}`}
              </span>
            </button>
          )}
          <button
            type="button"
            className="rosi-icon-btn"
            title={`Theme: ${theme}`}
            onClick={cycleTheme}
            aria-label="Cycle theme"
          >
            {theme === 'light' ? <Sun size={16} strokeWidth={1.8} /> : theme === 'dark' ? <Moon size={16} strokeWidth={1.8} /> : <Monitor size={16} strokeWidth={1.8} />}
          </button>
          <button type="button" className="rosi-icon-btn" title="Help & tips" onClick={() => setShowHelpModal(true)} aria-label="Help">
            <CircleHelp size={17} strokeWidth={1.8} />
          </button>
          <button type="button" className="rosi-icon-btn" title={t.contactSupport} onClick={() => setShowSupportModal(true)} aria-label={t.contactSupport}>
            <Heart size={16} strokeWidth={1.8} />
          </button>
        </div>
      </header>

      <main className="rosi-main">
        {(error || notice) && (
          <div className="rosi-alerts">
            {error && (
              <div className="alert error-alert">
                <span className="alert-text">{error}</span>
                <button className="alert-close" onClick={() => setError('')} aria-label="Dismiss error"><X size={15} strokeWidth={1.8} /></button>
              </div>
            )}
            {notice && (
              <div className="alert success-alert">
                <Check size={16} strokeWidth={1.8} />
                <span className="alert-text">{notice}</span>
                <button className="alert-close" onClick={() => setNotice('')} aria-label="Dismiss notice"><X size={15} strokeWidth={1.8} /></button>
              </div>
            )}
          </div>
        )}

        {page === 'home' && (
          <div className="rosi-home">
            <div className="rosi-hero-wrap">
              <section className="rosi-hero-card">
                <h1>{t.rosiTitle}</h1>
                <p>{t.rosiSub}</p>

                <div className="rosi-url-row">
                  <div className="rosi-input-wrap">
                    <Link2 size={16} strokeWidth={1.8} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
                    <input
                      ref={urlInputRef}
                      value={url}
                      onChange={e => setUrl(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter' && !analyzing) void analyze() }}
                      placeholder="https://youtube.com/watch?v=..."
                      aria-label="Media URL"
                    />
                    {url && (
                      <button className="url-clear-btn" onClick={() => setUrl('')} title="Clear link" aria-label="Clear link">
                        <X size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    <button className="rosi-paste-icon-btn" onClick={() => void pasteFromClipboard()} type="button" title={t.paste} aria-label={t.paste}>
                      <ClipboardPaste size={15} strokeWidth={1.8} />
                    </button>
                  </div>
                  <button className="rosi-primary-btn" onClick={() => void analyze()} disabled={analyzing}>
                    {analyzing ? <LoaderCircle className="spin" size={16} strokeWidth={1.8} /> : <Download size={16} strokeWidth={1.8} />}
                    <span>{analyzing ? t.checking : t.download}</span>
                  </button>
                </div>

                {media && (
                  <div className="media-preview">
                    <div className="preview-thumb">
                      {media.thumbnail ? <img src={media.thumbnail} alt="" /> : <FileVideo size={26} strokeWidth={1.8} />}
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
                      <X size={16} strokeWidth={1.8} />
                    </button>

                    {media.playlistItems && media.playlistItems.length > 0 && (
                      <div className="playlist-box">
                        <div className="playlist-actions">
                          <button type="button" className="text-button" onClick={() => setSelectedPlaylistUrls(media.playlistItems!.map(i => i.url))}>
                            Select all
                          </button>
                          <button type="button" className="text-button" onClick={() => setSelectedPlaylistUrls([])}>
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
                          <Video size={16} strokeWidth={1.8} /> Video (MP4)
                        </button>
                        <button className={kind === 'audio' ? 'selected' : ''} onClick={() => setKind('audio')}>
                          <Music2 size={16} strokeWidth={1.8} /> Audio (MP3)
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
                          <ChevronDown size={15} strokeWidth={1.8} />
                        </label>
                      ) : kind === 'audio' ? (
                        <div className="audio-format">
                          <FileAudio size={16} strokeWidth={1.8} />
                          <span>MP3 · Best audio quality</span>
                        </div>
                      ) : (
                        <div className="audio-format">
                          <Video size={16} strokeWidth={1.8} />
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
                        <Download size={16} strokeWidth={1.8} />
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
            </div>

            <section className="rosi-queue-card">
              <div className="rosi-queue-head">
                <div className="rosi-queue-title">
                  <ListVideo size={16} strokeWidth={1.8} style={{ color: 'var(--text-accent)' }} />
                  <span>{t.queue}</span>
                  <span className="rosi-count-pill">{queueTasks.length}</span>
                </div>
                <div className="rosi-queue-head-right">
                  <div className="segmented" style={{ padding: 2 }}>
                    <button type="button" className={kind === 'video' ? 'selected' : ''} onClick={() => setKind('video')} style={{ padding: '4px 9px', fontSize: 11.5 }}>
                      MP4
                    </button>
                    <button type="button" className={kind === 'audio' ? 'selected' : ''} onClick={() => setKind('audio')} style={{ padding: '4px 9px', fontSize: 11.5 }}>
                      MP3
                    </button>
                  </div>
                  {kind === 'video' && (
                    <label className="subtitle-toggle" style={{ fontSize: 11.5 }}>
                      <input type="checkbox" checked={includeSubtitles} onChange={e => setIncludeSubtitles(e.target.checked)} />
                      <span>.srt</span>
                    </label>
                  )}
                  <button type="button" className="text-button" onClick={() => navigate('downloads')} style={{ fontSize: 12 }}>
                    {t.viewAll} <ExternalLink size={13} strokeWidth={1.8} />
                  </button>
                </div>
              </div>

              <div className="rosi-queue-input-row">
                <textarea
                  className="rosi-queue-textarea"
                  rows={1}
                  value={batchText}
                  onChange={e => setBatchText(e.target.value)}
                  placeholder={t.batchPlaceholder}
                />
                <button
                  type="button"
                  className="rosi-primary-btn compact"
                  onClick={() => void startBatchDownload()}
                  disabled={submitting || extractBatchLinks(batchText).length === 0}
                >
                  <Plus size={15} strokeWidth={1.8} />
                  <span>
                    {submitting
                      ? t.adding
                      : extractBatchLinks(batchText).length > 0
                        ? `${t.addUrls} (${extractBatchLinks(batchText).length})`
                        : t.addUrls}
                  </span>
                </button>
              </div>

              <div className="rosi-queue-controls">
                <button
                  type="button"
                  className="rosi-pill-btn"
                  disabled={submitting || (extractBatchLinks(batchText).length === 0 && pausedTasks.length === 0)}
                  onClick={() => {
                    if (extractBatchLinks(batchText).length > 0) void startBatchDownload()
                    else if (pausedTasks.length > 0) void resumeAllTasks()
                  }}
                >
                  <Play size={13} strokeWidth={1.8} />
                  <span>{pausedTasks.length > 0 && extractBatchLinks(batchText).length === 0 ? t.resumeAll : t.startQueue}</span>
                </button>
                {runningTasks.length > 0 && (
                  <button type="button" className="rosi-pill-btn" onClick={() => void pauseAllTasks()}>
                    <Pause size={13} strokeWidth={1.8} />
                    <span>{t.pauseAll}</span>
                  </button>
                )}
                <button
                  type="button"
                  className="rosi-pill-btn"
                  disabled={queueTasks.length === 0}
                  onClick={() => setConfirmCancelAll(true)}
                >
                  <Square size={12} strokeWidth={1.8} />
                  <span>{t.cancelQueue}</span>
                </button>
                <button
                  type="button"
                  className="rosi-pill-btn"
                  disabled={!batchText && completedCount === 0}
                  onClick={() => {
                    if (batchText) setBatchText('')
                    if (completedCount > 0) void clearCompletedTasks()
                  }}
                >
                  <Trash2 size={13} strokeWidth={1.8} />
                  <span>{t.clearQueue}</span>
                </button>
              </div>

              {queueTasks.length > 0 ? (
                <div className="rosi-queue-list">
                  <TaskList
                    tasks={queueTasks}
                    t={t}
                    onPause={id => void pauseTask(id)}
                    onResume={id => void resumeTask(id)}
                    onCancel={id => void cancelTask(id)}
                    onOpen={path => void openTaskFile(path)}
                    onReveal={path => void revealTaskFile(path)}
                    onRetry={item => void retryTask(item)}
                    onCopyLink={link => void copyTaskLink(link)}
                    emptyTitle={t.emptyTitle}
                    emptyText={t.queueStatusEmpty}
                  />
                </div>
              ) : (
                <div className="rosi-queue-empty">{t.queueStatusEmpty}</div>
              )}
            </section>

            <footer className="rosi-footer">
              <button type="button" className="rosi-footer-link" onClick={() => navigate('history')}>{t.history}</button>
              <span>·</span>
              <button type="button" className="rosi-footer-link" onClick={() => void openDownloadsFolder()}>{t.openFolder}</button>
              <span>·</span>
              <button type="button" className="rosi-footer-link" onClick={() => setShowSupportModal(true)}>{t.supportProject}</button>
              <span>·</span>
              <span>
                {t.creditsLabel} <span className="rosi-footer-heart"><Heart size={12} fill="currentColor" strokeWidth={1.8} /></span>
              </span>
            </footer>
          </div>
        )}

          {page === 'downloads' && (
            <div className="rosi-subpage">
              <PageHeader title={t.queueTitle} subtitle={t.queueSub} onBack={() => navigate('home')} backLabel={t.backToHome} />
              <div className="download-center-card">
                <div className="dc-metrics">
                  <div className="dc-metric">
                    <span>{t.overallProgress}</span>
                    <strong>{overallProgress}%</strong>
                  </div>
                  <div className="dc-metric">
                    <span>{t.totalDownloads}</span>
                    <strong>{tasks.length}</strong>
                  </div>
                  <div className="dc-metric">
                    <span>{t.activeCountLabel}</span>
                    <strong>{runningTasks.length}</strong>
                  </div>
                  <div className="dc-metric">
                    <span>{t.queuedDownloads}</span>
                    <strong>{pendingCount}</strong>
                  </div>
                  <div className="dc-metric">
                    <span>{t.downloadSpeed}</span>
                    <strong>{activeSpeed}</strong>
                  </div>
                </div>
                <div className="dc-actions">
                  {runningTasks.length > 0 && (
                    <button type="button" className="secondary-button" onClick={() => void pauseAllTasks()}>
                      <Pause size={15} strokeWidth={1.8} /> {t.pauseAll}
                    </button>
                  )}
                  {pausedTasks.length > 0 && (
                    <button type="button" className="primary-button" onClick={() => void resumeAllTasks()}>
                      <Play size={15} strokeWidth={1.8} /> {t.resumeAll}
                    </button>
                  )}
                  <button type="button" className="secondary-button" onClick={() => void openDownloadsFolder()}>
                    <FolderOpen size={15} strokeWidth={1.8} /> {t.openFolder}
                  </button>
                  {completedCount > 0 && (
                    <button type="button" className="secondary-button" onClick={() => void clearCompletedTasks()}>
                      <Check size={15} strokeWidth={1.8} /> {t.clearCompleted}
                    </button>
                  )}
                  {queueTasks.length > 0 && (
                    <button type="button" className="danger-button" onClick={() => setConfirmCancelAll(true)}>
                      <X size={15} strokeWidth={1.8} /> {t.cancelAll}
                    </button>
                  )}
                  <button type="button" className="text-button" onClick={() => navigate('home')}>
                    <Plus size={15} strokeWidth={1.8} /> {t.newDownload}
                  </button>
                  {settings?.downloadDirectory && (
                    <span className="dc-location" title={settings.downloadDirectory}>{settings.downloadDirectory}</span>
                  )}
                </div>
              </div>

              <TaskList
                tasks={queueTasks}
                t={t}
                onPause={id => void pauseTask(id)}
                onResume={id => void resumeTask(id)}
                onCancel={id => void cancelTask(id)}
                onOpen={path => void openTaskFile(path)}
                onReveal={path => void revealTaskFile(path)}
                onRetry={item => void retryTask(item)}
                onCopyLink={link => void copyTaskLink(link)}
                emptyTitle={t.emptyTitle}
                emptyText={t.emptyQueue}
                emptyActionLabel={t.newDownload}
                onEmptyAction={() => navigate('home')}
              />
            </div>
          )}

          {page === 'history' && (
            <div className="rosi-subpage">
              <PageHeader title={t.historyTitle} subtitle={t.historySub} onBack={() => navigate('home')} backLabel={t.backToHome} />
              <div className="history-toolbar">
                <label className="history-search">
                  <Search size={15} strokeWidth={1.8} />
                  <input
                    value={historyQuery}
                    onChange={e => setHistoryQuery(e.target.value)}
                    placeholder={t.filterPlaceholder}
                    aria-label="Search history"
                  />
                  {historyQuery && (
                    <button type="button" className="url-clear-btn" onClick={() => setHistoryQuery('')} aria-label="Clear search">
                      <X size={14} strokeWidth={1.8} />
                    </button>
                  )}
                </label>
                <div className="history-filters">
                  <select className="filter-select" value={platformFilter} onChange={e => setPlatformFilter(e.target.value as typeof platformFilter)} aria-label="Filter by platform">
                    <option value="all">{t.allPlatforms}</option>
                    <option value="YouTube">YouTube</option>
                    <option value="Facebook">Facebook</option>
                    <option value="TikTok">TikTok</option>
                  </select>
                  <select className="filter-select" value={formatFilter} onChange={e => setFormatFilter(e.target.value as typeof formatFilter)} aria-label="Filter by format">
                    <option value="all">{t.allFormats}</option>
                    <option value="video">MP4</option>
                    <option value="audio">MP3</option>
                  </select>
                  <select className="filter-select" value={statusFilter} onChange={e => setStatusFilter(e.target.value as typeof statusFilter)} aria-label="Filter by status">
                    <option value="all">{t.allStatuses}</option>
                    <option value="completed">{t.statusCompleted}</option>
                    <option value="failed">{t.statusFailed}</option>
                    <option value="cancelled">{t.statusCancelled}</option>
                  </select>
                </div>
                {tasks.some(item => item.status === 'failed') && (
                  <button className="secondary-button" onClick={() => void retryFailedTasks()}>
                    <RotateCcw size={15} strokeWidth={1.8} /> {t.retryFailed}
                  </button>
                )}
                {tasks.some(item => ['completed', 'failed', 'cancelled'].includes(item.status)) && (
                  <button className="secondary-button" onClick={() => setConfirmClear(true)}>
                    <Trash2 size={15} strokeWidth={1.8} /> {t.clearHistory}
                  </button>
                )}
              </div>
              <TaskList
                tasks={historyTasks}
                t={t}
                onPause={id => void pauseTask(id)}
                onResume={id => void resumeTask(id)}
                onCancel={id => void cancelTask(id)}
                onOpen={path => void openTaskFile(path)}
                onReveal={path => void revealTaskFile(path)}
                onRetry={item => void retryTask(item)}
                onCopyLink={link => void copyTaskLink(link)}
                onRemove={id => void removeTask(id)}
                emptyTitle={t.emptyTitle}
                emptyText={historyQuery || platformFilter !== 'all' || formatFilter !== 'all' || statusFilter !== 'all' ? t.noMatches : t.emptyHistory}
              />
            </div>
          )}

          {page === 'settings' && (
            <div className="rosi-subpage">
              <PageHeader title={t.settingsTitle} subtitle={t.settingsSub} onBack={() => navigate('home')} backLabel={t.backToHome} />
              {settings && (
                <div className="settings-card">
                  <div className="settings-section">
                    <div className="settings-icon"><FolderOpen size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.downloadLocation}</h3>
                      <p>{t.downloadLocationSub}</p>
                      <div className="folder-picker">
                        <span title={settings.downloadDirectory}>{settings.downloadDirectory}</span>
                        <button className="secondary-button" onClick={() => void chooseFolder()}>
                          {t.browse} <FolderOpen size={15} strokeWidth={1.8} />
                        </button>
                        <button className="secondary-button" onClick={() => void openDownloadsFolder()}>
                          {t.openFolder} <ExternalLink size={15} strokeWidth={1.8} />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><SlidersHorizontal size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.concurrentDownloads}</h3>
                      <p>{t.concurrentDownloadsSub}</p>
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
                    <div className="settings-icon"><Download size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.defaultFormat}</h3>
                      <p>{t.defaultFormatSub}</p>
                      <div className="segmented settings-segment">
                        <button className={settings.defaultKind === 'video' ? 'selected' : ''} onClick={() => setSettings({ ...settings, defaultKind: 'video' })}>
                          <Video size={16} strokeWidth={1.8} /> Video (MP4)
                        </button>
                        <button className={settings.defaultKind === 'audio' ? 'selected' : ''} onClick={() => setSettings({ ...settings, defaultKind: 'audio' })}>
                          <Music2 size={16} strokeWidth={1.8} /> Audio (MP3)
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon">{theme === 'light' ? <Sun size={18} strokeWidth={1.8} /> : theme === 'dark' ? <Moon size={18} strokeWidth={1.8} /> : <Monitor size={18} strokeWidth={1.8} />}</div>
                    <div className="settings-copy">
                      <h3>{t.appearance}</h3>
                      <p>{t.appearanceSub}</p>
                      <div className="segmented settings-segment">
                        <button type="button" className={theme === 'light' ? 'selected' : ''} onClick={() => setTheme('light')}>
                          <Sun size={15} strokeWidth={1.8} /> {t.light}
                        </button>
                        <button type="button" className={theme === 'dark' ? 'selected' : ''} onClick={() => setTheme('dark')}>
                          <Moon size={15} strokeWidth={1.8} /> {t.dark}
                        </button>
                        <button type="button" className={theme === 'system' ? 'selected' : ''} onClick={() => setTheme('system')}>
                          <Monitor size={15} strokeWidth={1.8} /> {t.system}
                        </button>
                      </div>
                      <h3 style={{ marginTop: 16 }}>{t.language}</h3>
                      <p>{t.languageSub}</p>
                      <div className="segmented settings-segment">
                        <button type="button" className={lang === 'en' ? 'selected' : ''} onClick={() => setLang('en')}>
                          English
                        </button>
                        <button type="button" className={lang === 'km' ? 'selected' : ''} onClick={() => setLang('km')}>
                          ភាសាខ្មែរ
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Bell size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.appBehavior}</h3>
                      <p>{t.appBehaviorSub}</p>
                      <div style={{ display: 'grid', gap: 10 }}>
                        <label className="auto-update-toggle" style={{ marginBottom: 0 }}>
                          <input
                            type="checkbox"
                            checked={settings.minimizeToTray}
                            onChange={e => setSettings({ ...settings, minimizeToTray: e.target.checked })}
                          />
                          <span>{t.trayToggle}</span>
                        </label>
                        <label className="auto-update-toggle" style={{ marginBottom: 0 }}>
                          <input
                            type="checkbox"
                            checked={settings.notificationsEnabled}
                            onChange={e => setSettings({ ...settings, notificationsEnabled: e.target.checked })}
                          />
                          <span>{t.notificationsToggle}</span>
                        </label>
                        <label className="auto-update-toggle" style={{ marginBottom: 0 }}>
                          <input
                            type="checkbox"
                            checked={settings.launchAtStartup}
                            onChange={e => setSettings({ ...settings, launchAtStartup: e.target.checked })}
                          />
                          <span>{t.startupToggle}</span>
                        </label>
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Cpu size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.downloadEngines}</h3>
                      <p>{t.downloadEnginesSub} {t.downloadEnginesNote}</p>
                      <label className="auto-update-toggle">
                        <input
                          type="checkbox"
                          checked={settings.autoUpdateTools}
                          onChange={e => setSettings({ ...settings, autoUpdateTools: e.target.checked })}
                        />
                        <span>{t.autoUpdateEngines}</span>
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
                                    {toolStateLabel(tool.status, tool.progress, t)}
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
                                    disabled={busy || runningTasks.length > 0}
                                    onClick={() => void installToolUpdates(id)}
                                  >
                                    {tool.status === 'updating' ? <LoaderCircle className="spin" size={14} strokeWidth={1.8} /> : <Download size={14} strokeWidth={1.8} />}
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
                          <RefreshCw className={toolStatus?.checking ? 'spin' : ''} size={15} strokeWidth={1.8} />
                          <span>{toolStatus?.checking ? t.checkingOfficial : t.checkForUpdates}</span>
                        </button>
                        {toolUpdateCount > 0 && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={Boolean(toolStatus?.checking || toolStatus?.updating || runningTasks.length > 0)}
                            onClick={() => void installToolUpdates()}
                          >
                            {toolStatus?.updating ? <LoaderCircle className="spin" size={15} strokeWidth={1.8} /> : <Download size={15} strokeWidth={1.8} />}
                            <span>{toolStatus?.updating ? 'Updating…' : `Update ${toolUpdateCount === 2 ? 'all' : 'available'}`}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><Download size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.appUpdates}</h3>
                      <p>
                        Installed version <strong>v{appUpdate?.currentVersion ?? '1.0.1'}</strong>. Checks GitHub Releases (<code>nhemchan98/Downloader-FSR</code>) and downloads updates automatically.
                      </p>
                      {appUpdate && (
                        <div className="engine-card" style={{ marginBottom: 12 }}>
                          <div className="engine-card-head">
                            <strong>App updater</strong>
                            <span className={`engine-badge ${appUpdate.status === 'downloaded' || appUpdate.status === 'up-to-date' ? 'up-to-date' : appUpdate.status === 'error' ? 'error' : appUpdate.status === 'checking' || appUpdate.status === 'downloading' ? 'updating' : ''}`}>
                              {appStateLabel(appUpdate.status, appUpdate.progress, t)}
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
                          <RefreshCw className={appUpdate?.status === 'checking' ? 'spin' : ''} size={15} strokeWidth={1.8} />
                          <span>{appUpdate?.status === 'checking' ? t.checkingGithub : t.checkAppUpdates}</span>
                        </button>
                        {appUpdate?.status === 'downloaded' && (
                          <button
                            type="button"
                            className="primary-button"
                            disabled={runningTasks.length > 0}
                            onClick={() => void restartToUpdateApp()}
                          >
                            <Download size={15} strokeWidth={1.8} />
                            <span>{t.restartAndUpdate} (v{appUpdate.availableVersion})</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="settings-divider" />
                  <div className="settings-section">
                    <div className="settings-icon"><MessageCircle size={18} strokeWidth={1.8} /></div>
                    <div className="settings-copy">
                      <h3>{t.contactSupport}</h3>
                      <p>{t.contactSupportSub}</p>
                      <div className="support-grid">
                        <button type="button" className="support-card" onClick={() => void openSupport('facebook')}>
                          <div className="support-card-icon"><MessageCircle size={17} strokeWidth={1.8} /></div>
                          <div className="support-card-text">
                            <strong>{t.facebookPage}</strong>
                            <span>nhemchan88</span>
                          </div>
                          <ExternalLink size={15} strokeWidth={1.8} className="support-arrow" />
                        </button>
                        <button type="button" className="support-card" onClick={() => void openSupport('telegram')}>
                          <div className="support-card-icon"><Send size={17} strokeWidth={1.8} /></div>
                          <div className="support-card-text">
                            <strong>{t.telegramContact}</strong>
                            <span>@nhemchan</span>
                          </div>
                          <ExternalLink size={15} strokeWidth={1.8} className="support-arrow" />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="settings-footer">
                    <div className="settings-note">
                      <ShieldCheck size={16} strokeWidth={1.8} /> {t.storedLocally} · {t.creditsLabel}
                    </div>
                    <button className="primary-button" onClick={() => void saveSettings()} disabled={saving}>
                      {saving ? <LoaderCircle className="spin" size={16} strokeWidth={1.8} /> : <Check size={16} strokeWidth={1.8} />}
                      <span>{saving ? t.saving : t.saveChanges}</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
      </main>

      {showSupportModal && (
        <div className="modal-backdrop" onClick={() => setShowSupportModal(false)}>
          <div className="help-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={t.contactSupport}>
            <div className="modal-header">
              <div className="modal-title">
                <img src={appLogo} alt="" />
                <div>
                  <strong>{t.contactSupport}</strong>
                  <span>{t.creditsLabel}</span>
                </div>
              </div>
              <button className="icon-button small" onClick={() => setShowSupportModal(false)} aria-label="Close"><X size={16} strokeWidth={1.8} /></button>
            </div>
            <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-secondary)' }}>{t.contactSupportSub}</p>
            <div className="support-grid" style={{ gridTemplateColumns: '1fr' }}>
              <button type="button" className="support-card" onClick={() => void openSupport('facebook')}>
                <div className="support-card-icon"><MessageCircle size={17} strokeWidth={1.8} /></div>
                <div className="support-card-text">
                  <strong>{t.facebookPage}</strong>
                  <span>nhemchan88</span>
                </div>
                <ExternalLink size={15} strokeWidth={1.8} className="support-arrow" />
              </button>
              <button type="button" className="support-card" onClick={() => void openSupport('telegram')}>
                <div className="support-card-icon"><Send size={17} strokeWidth={1.8} /></div>
                <div className="support-card-text">
                  <strong>{t.telegramContact}</strong>
                  <span>@nhemchan</span>
                </div>
                <ExternalLink size={15} strokeWidth={1.8} className="support-arrow" />
              </button>
            </div>
          </div>
        </div>
      )}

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
              <button className="icon-button small" onClick={() => setShowHelpModal(false)} aria-label="Close help"><X size={16} strokeWidth={1.8} /></button>
            </div>
            <ul className="help-list">
              <li><strong>Supported links:</strong> HTTPS links from YouTube, Facebook, and TikTok (including playlists).</li>
              <li><strong>Fast workflow:</strong> Click <em>Paste</em> (or press <code>Enter</code>) to analyze a link, choose Video or MP3, then click <em>Download</em>.</li>
              <li><strong>Engines:</strong> Powered locally by <code>yt-dlp</code> and <code>FFmpeg</code> with SHA-256 verified updates.</li>
              <li><strong>Credits:</strong> Created by <strong>Nhem Chan</strong> (<code>github.com/nhemchan98/Downloader-FSR</code>) · Built with Electron, React &amp; Lucide.</li>
            </ul>
            <div className="modal-footer">
              <button className="secondary-button" onClick={() => void openDownloadsFolder()}>
                <FolderOpen size={15} strokeWidth={1.8} /> {t.openFolder}
              </button>
              <button className="primary-button" onClick={() => setShowHelpModal(false)}>Got it</button>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={confirmClear}
        title={t.clearHistoryTitle}
        body={t.clearHistoryBody}
        confirmLabel={t.clearHistory}
        cancelLabel={t.cancel}
        icon={<Trash2 size={18} strokeWidth={1.8} />}
        onConfirm={() => void clearHistory()}
        onCancel={() => setConfirmClear(false)}
      />

      <ConfirmDialog
        open={confirmCancelAll}
        title={t.cancelAllTitle}
        body={t.cancelAllBody}
        confirmLabel={t.cancelAll}
        cancelLabel={t.cancel}
        icon={<X size={18} strokeWidth={1.8} />}
        onConfirm={() => void cancelAllTasks()}
        onCancel={() => setConfirmCancelAll(false)}
      />

      {showUpdateModal && toolStatus && (
        <div className="modal-backdrop" onClick={() => { if (!toolStatus.updating) setShowUpdateModal(false) }}>
          <div className="help-modal update-modal" onClick={e => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Engine updates available">
            <div className="modal-header">
              <div className="modal-title">
                <div className="update-modal-icon"><Download size={18} strokeWidth={1.8} /></div>
                <div>
                  <strong>Updates available</strong>
                  <span>New official engine release found</span>
                </div>
              </div>
              {!toolStatus.updating && (
                <button className="icon-button small" onClick={() => setShowUpdateModal(false)} aria-label="Close update prompt">
                  <X size={16} strokeWidth={1.8} />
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
                    <span className={`engine-badge ${tool.status}`}>{toolStateLabel(tool.status, tool.progress, t)}</span>
                  </div>
                ))}
            </div>

            <p className="update-modal-note">
              <ShieldCheck size={15} strokeWidth={1.8} />
              <span>Downloaded from official GitHub / gyan.dev releases and verified with SHA-256.</span>
            </p>
            {runningTasks.length > 0 && (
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
                disabled={toolStatus.updating || runningTasks.length > 0}
                onClick={() => {
                  void installToolUpdates().then(ok => {
                    if (ok) setShowUpdateModal(false)
                  })
                }}
              >
                {toolStatus.updating ? <LoaderCircle className="spin" size={15} strokeWidth={1.8} /> : <Download size={15} strokeWidth={1.8} />}
                <span>{toolStatus.updating ? 'Updating…' : 'Update now'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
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

function toolStateLabel(status: ToolUpdateSnapshot['tools']['yt-dlp']['status'], progress = 0, t?: typeof translations['en']) {
  if (status === 'updating') return progress > 0 ? `Updating ${Math.round(progress)}%` : 'Updating…'
  return ({
    idle: 'Ready',
    checking: 'Checking…',
    'up-to-date': t?.upToDate ?? 'Up to Date',
    'update-available': 'Update available',
    updating: 'Updating…',
    updated: 'Updated',
    error: 'Failed'
  })[status]
}

function appStateLabel(status: AppUpdateInfo['status'], progress: number, t?: typeof translations['en']) {
  if (status === 'downloading') return `Downloading ${Math.round(progress)}%`
  return ({
    idle: 'Ready',
    checking: 'Checking…',
    available: 'Update available',
    downloading: 'Downloading…',
    downloaded: 'Ready to install',
    'up-to-date': t?.upToDate ?? 'Up to Date',
    error: 'Failed',
    'dev-mode': 'Dev mode'
  })[status]
}

function PageHeader({ title, subtitle, onBack, backLabel }: { title: string; subtitle: string; onBack: () => void; backLabel: string }) {
  return (
    <div className="rosi-subpage-head">
      <div className="simple-page-heading">
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      <button type="button" className="secondary-button" onClick={onBack}>
        <ArrowLeft size={15} strokeWidth={1.8} />
        <span>{backLabel}</span>
      </button>
    </div>
  )
}
