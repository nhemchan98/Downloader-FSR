import { Fragment, useEffect, useMemo, useState } from 'react'
import {
  ArrowDown, ArrowUp, Copy, FileAudio, FileVideo, FolderOpen,
  MoreHorizontal, Pause, Play, RotateCcw, Trash2, X
} from 'lucide-react'
import type { DownloadTask } from '../../../shared/contracts'
import type { Translations } from '../i18n'
import appLogo from '../assets/logo.png'

export type GroupByMode = 'none' | 'platform' | 'status' | 'format'
type SortKey = 'title' | 'size' | 'status' | 'kind' | 'date'
type SortDir = 'asc' | 'desc'

const formatBytes = (bytes?: number) => {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

interface DownloadTableProps {
  tasks: DownloadTask[]
  groupBy?: GroupByMode
  selectedIds: string[]
  onToggleSelect: (id: string) => void
  onToggleSelectAll: (ids: string[]) => void
  t: Translations
  onPause: (id: string) => void
  onResume: (id: string) => void
  onCancel: (id: string) => void
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onRetry: (task: DownloadTask) => void
  onCopyLink: (url: string) => void
  onCopyError: (error: string) => void
  onRemove: (id: string) => void
  emptyTitle: string
  emptyText: string
}

export function DownloadTable({
  tasks,
  groupBy = 'none',
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  t,
  onPause,
  onResume,
  onCancel,
  onOpen,
  onReveal,
  onRetry,
  onCopyLink,
  onCopyError,
  onRemove,
  emptyTitle,
  emptyText
}: DownloadTableProps) {
  const [sortKey, setSortKey] = useState<SortKey>('date')
  const [sortDir, setSortDir] = useState<SortDir>('desc')
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  useEffect(() => {
    if (!openMenuId) return
    const close = () => setOpenMenuId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuId])

  const sortedTasks = useMemo(() => {
    const copy = [...tasks]
    if (sortKey === 'date') {
      return sortDir === 'desc' ? copy : copy.reverse()
    }
    copy.sort((a, b) => {
      let cmp = 0
      if (sortKey === 'title') cmp = a.title.localeCompare(b.title)
      else if (sortKey === 'size') cmp = (a.totalBytes ?? 0) - (b.totalBytes ?? 0)
      else if (sortKey === 'status') cmp = a.status.localeCompare(b.status)
      else if (sortKey === 'kind') cmp = a.kind.localeCompare(b.kind)
      return sortDir === 'asc' ? cmp : -cmp
    })
    return copy
  }, [tasks, sortKey, sortDir])

  function handleSort(key: SortKey) {
    if (sortKey === key) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(key)
      setSortDir('asc')
    }
  }

  const allSelected = tasks.length > 0 && tasks.every(item => selectedIds.includes(item.id))

  const statusText: Record<DownloadTask['status'], string> = {
    queued: t.statusQueued,
    analyzing: t.statusPreparing,
    downloading: t.statusDownloading,
    paused: t.statusPaused,
    completed: t.statusCompleted,
    failed: t.statusFailed,
    cancelled: t.statusCancelled
  }

  const groupedSections = useMemo(() => {
    if (groupBy === 'none') {
      return [{ key: 'all', label: '', items: sortedTasks }]
    }
    const map = new Map<string, DownloadTask[]>()
    for (const item of sortedTasks) {
      const label =
        groupBy === 'platform'
          ? item.platform
          : groupBy === 'format'
            ? (item.kind === 'audio' ? 'Audio (MP3)' : 'Video (MP4)')
            : statusText[item.status]
      const list = map.get(label)
      if (list) list.push(item)
      else map.set(label, [item])
    }
    return [...map.entries()].map(([label, items]) => ({ key: label, label, items }))
  }, [sortedTasks, groupBy, statusText])

  if (!tasks.length) {
    return (
      <div className="idm-empty">
        <img src={appLogo} alt="Downloader" className="idm-empty-logo" />
        <strong>{emptyTitle}</strong>
        <p>{emptyText}</p>
        <div className="idm-empty-chips">
          <span>YouTube 4K</span>
          <span>Facebook</span>
          <span>TikTok</span>
          <span>Instagram</span>
          <span>MP4 · MP3 · SRT</span>
        </div>
      </div>
    )
  }

  const SortIcon = ({ col }: { col: SortKey }) => {
    if (sortKey !== col) return null
    return sortDir === 'asc' ? <ArrowUp size={12} strokeWidth={2} /> : <ArrowDown size={12} strokeWidth={2} />
  }

  return (
    <div className="idm-table-wrap">
      <table className="idm-table">
        <thead>
          <tr>
            <th className="idm-col-check">
              <input
                type="checkbox"
                checked={allSelected}
                onChange={() => onToggleSelectAll(allSelected ? [] : tasks.map(x => x.id))}
                aria-label="Select all downloads"
              />
            </th>
            <th className="idm-sortable" onClick={() => handleSort('title')}>
              <span>{t.colName} <SortIcon col="title" /></span>
            </th>
            <th className="idm-col-size idm-sortable" onClick={() => handleSort('size')}>
              <span>{t.colSize} <SortIcon col="size" /></span>
            </th>
            <th className="idm-col-status idm-sortable" onClick={() => handleSort('status')}>
              <span>{t.colStatus} <SortIcon col="status" /></span>
            </th>
            <th className="idm-col-speed">{t.colSpeed}</th>
            <th className="idm-col-eta">{t.colEta}</th>
            <th className="idm-col-format idm-sortable" onClick={() => handleSort('kind')}>
              <span>{t.colFormat} <SortIcon col="kind" /></span>
            </th>
            <th className="idm-col-actions" />
          </tr>
        </thead>
        <tbody>
          {groupedSections.map(section => (
            <Fragment key={section.key}>
              {groupBy !== 'none' && (
                <tr className="idm-group-row">
                  <td colSpan={8}>
                    <span className="idm-group-label">
                      <span>{section.label}</span>
                      <span className="idm-group-count">{section.items.length}</span>
                    </span>
                  </td>
                </tr>
              )}
              {section.items.map(task => {
            const checked = selectedIds.includes(task.id)
            const isRunning = ['queued', 'analyzing', 'downloading'].includes(task.status)
            const isPaused = task.status === 'paused'
            const canRetry = task.status === 'failed' || task.status === 'cancelled'
            const downloaded = formatBytes(task.downloadedBytes)
            const total = formatBytes(task.totalBytes)
            const menuOpen = openMenuId === task.id

            return (
              <tr
                key={task.id}
                className={checked ? 'selected' : ''}
                onClick={() => onToggleSelect(task.id)}
                onDoubleClick={() => {
                  if (task.status === 'completed' && task.filePath) onOpen(task.filePath)
                }}
              >
                <td className="idm-col-check" onClick={e => e.stopPropagation()}>
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => onToggleSelect(task.id)}
                    aria-label={`Select ${task.title}`}
                  />
                </td>
                <td className="idm-cell-name">
                  <div className="idm-name-wrap">
                    {task.thumbnail ? (
                      <div className="idm-thumb"><img src={task.thumbnail} alt="" /></div>
                    ) : (
                      <div className={`idm-file-icon ${task.kind}`}>
                        {task.kind === 'audio' ? <FileAudio size={15} strokeWidth={1.8} /> : <FileVideo size={15} strokeWidth={1.8} />}
                      </div>
                    )}
                    <div className="idm-name-text">
                      <strong title={task.title}>{task.title}</strong>
                      <div className="idm-name-sub">
                        <span className="idm-platform-tag">{task.platform}</span>
                        {task.filePath && <span className="idm-filename">{task.filePath.split(/[\\/]/).pop()}</span>}
                        {task.error && <span className="idm-row-error" title={task.error}>{task.error}</span>}
                      </div>
                    </div>
                  </div>
                </td>
                <td className="idm-col-size">
                  {isRunning || isPaused
                    ? (total && downloaded ? `${downloaded} / ${total}` : total || downloaded || '—')
                    : (total || '—')}
                </td>
                <td className="idm-col-status">
                  <div className="idm-status-cell">
                    <span className={`status-pill ${task.status}`}>
                      {task.status === 'downloading' && <span className="mini-pulse" />}
                      {statusText[task.status]}
                      {(isRunning || isPaused) && task.status !== 'queued' ? ` ${Math.round(task.progress)}%` : ''}
                    </span>
                    {(isRunning || isPaused) && (
                      <div className="progress-track idm-mini-track">
                        <div
                          className={`progress-fill ${task.status === 'analyzing' ? 'indeterminate' : ''}`}
                          style={{ width: task.status === 'analyzing' ? '35%' : `${task.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                </td>
                <td className="idm-col-speed">{task.status === 'downloading' && task.speed ? task.speed : '—'}</td>
                <td className="idm-col-eta">{task.status === 'downloading' && task.eta ? task.eta : '—'}</td>
                <td className="idm-col-format">
                  <span className="idm-format-tag">{task.kind === 'audio' ? 'MP3' : 'MP4'}</span>
                  {task.includeSubtitles && <span className="idm-format-tag" style={{ marginLeft: 4 }}>SRT</span>}
                </td>
                <td className="idm-col-actions" onClick={e => e.stopPropagation()}>
                  <div className="idm-row-actions">
                    {task.status === 'completed' && task.filePath && (
                      <button type="button" className="icon-button small" title={t.playOpen} onClick={() => onOpen(task.filePath!)}>
                        <Play size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    {task.filePath && (
                      <button type="button" className="icon-button small" title={t.showInFolder} onClick={() => onReveal(task.filePath!)}>
                        <FolderOpen size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    {isRunning && (
                      <button type="button" className="icon-button small" title={t.pause} onClick={() => onPause(task.id)}>
                        <Pause size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    {isPaused && (
                      <button type="button" className="icon-button small" title={t.resume} onClick={() => onResume(task.id)}>
                        <Play size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    {canRetry && (
                      <button type="button" className="icon-button small" title={t.retry} onClick={() => onRetry(task)}>
                        <RotateCcw size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    {(isRunning || isPaused) && (
                      <button type="button" className="icon-button small danger-hover" title={t.cancel} onClick={() => onCancel(task.id)}>
                        <X size={14} strokeWidth={1.8} />
                      </button>
                    )}
                    <div className="more-menu-wrap">
                      <button
                        type="button"
                        className="icon-button small"
                        title={t.moreActions}
                        aria-expanded={menuOpen}
                        onClick={() => setOpenMenuId(menuOpen ? null : task.id)}
                      >
                        <MoreHorizontal size={14} strokeWidth={1.8} />
                      </button>
                      {menuOpen && (
                        <div className="more-menu" role="menu">
                          {task.status === 'completed' && task.filePath && (
                            <button type="button" onClick={() => { setOpenMenuId(null); onOpen(task.filePath!) }}>
                              <Play size={14} strokeWidth={1.8} /> {t.playOpen}
                            </button>
                          )}
                          {task.filePath && (
                            <button type="button" onClick={() => { setOpenMenuId(null); onReveal(task.filePath!) }}>
                              <FolderOpen size={14} strokeWidth={1.8} /> {t.showInFolder}
                            </button>
                          )}
                          <button type="button" onClick={() => { setOpenMenuId(null); onCopyLink(task.url) }}>
                            <Copy size={14} strokeWidth={1.8} /> {t.copyLink}
                          </button>
                          {task.error && (
                            <button type="button" onClick={() => { setOpenMenuId(null); onCopyError(task.error!) }}>
                              <Copy size={14} strokeWidth={1.8} /> {t.copyError}
                            </button>
                          )}
                          {canRetry && (
                            <button type="button" onClick={() => { setOpenMenuId(null); onRetry(task) }}>
                              <RotateCcw size={14} strokeWidth={1.8} /> {t.retry}
                            </button>
                          )}
                          {!isRunning && !isPaused && (
                            <button type="button" className="danger" onClick={() => { setOpenMenuId(null); onRemove(task.id) }}>
                              <Trash2 size={14} strokeWidth={1.8} /> {t.remove}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </td>
              </tr>
            )
          })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
