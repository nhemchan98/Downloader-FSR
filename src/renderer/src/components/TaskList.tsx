import { useEffect, useState } from 'react'
import {
  Check, Copy, Download, FileAudio, FileVideo, FolderOpen,
  MoreHorizontal, Pause, Play, Plus, RotateCcw, Trash2, X
} from 'lucide-react'
import type { DownloadTask } from '../../../shared/contracts'
import type { Translations } from '../i18n'

const formatBytes = (bytes?: number) => {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(0)} KB`
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`
  return `${(bytes / 1073741824).toFixed(2)} GB`
}

interface TaskListProps {
  tasks: DownloadTask[]
  t: Translations
  onPause: (id: string) => void
  onResume: (id: string) => void
  onCancel: (id: string) => void
  onOpen: (path: string) => void
  onReveal: (path: string) => void
  onRetry: (task: DownloadTask) => void
  onCopyLink: (url: string) => void
  onRemove?: (id: string) => void
  emptyTitle: string
  emptyText: string
  emptyActionLabel?: string
  onEmptyAction?: () => void
}

export function TaskList({
  tasks,
  t,
  onPause,
  onResume,
  onCancel,
  onOpen,
  onReveal,
  onRetry,
  onCopyLink,
  onRemove,
  emptyTitle,
  emptyText,
  emptyActionLabel,
  onEmptyAction
}: TaskListProps) {
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  useEffect(() => {
    if (!openMenuId) return
    const close = () => setOpenMenuId(null)
    window.addEventListener('click', close)
    return () => window.removeEventListener('click', close)
  }, [openMenuId])

  if (!tasks.length) {
    return (
      <div className="empty-state">
        <div className="empty-icon"><Download size={20} strokeWidth={1.8} /></div>
        <strong>{emptyTitle}</strong>
        <p>{emptyText}</p>
        {emptyActionLabel && onEmptyAction && (
          <button type="button" className="primary-button" style={{ margin: '12px auto 0' }} onClick={onEmptyAction}>
            <Plus size={16} strokeWidth={1.8} /> {emptyActionLabel}
          </button>
        )}
      </div>
    )
  }

  const statusText: Record<DownloadTask['status'], string> = {
    queued: t.statusQueued,
    analyzing: t.statusPreparing,
    downloading: t.statusDownloading,
    paused: t.statusPaused,
    completed: t.statusCompleted,
    failed: t.statusFailed,
    cancelled: t.statusCancelled
  }

  return (
    <div className="task-list">
      {tasks.map(task => {
        const downloaded = formatBytes(task.downloadedBytes)
        const total = formatBytes(task.totalBytes)
        const isRunning = ['queued', 'analyzing', 'downloading'].includes(task.status)
        const isPaused = task.status === 'paused'
        const canRetry = task.status === 'failed' || task.status === 'cancelled'
        const menuOpen = openMenuId === task.id

        return (
          <div className="task-row" key={task.id}>
            {task.thumbnail ? (
              <div className="task-thumb">
                <img src={task.thumbnail} alt="" />
              </div>
            ) : (
              <div className={`task-file-icon ${task.kind}`}>
                {task.kind === 'audio' ? <FileAudio size={18} strokeWidth={1.8} /> : <FileVideo size={18} strokeWidth={1.8} />}
              </div>
            )}

            <div className="task-main">
              <div className="task-title-line">
                <strong title={task.title}>{task.title}</strong>
                <span className={`status-pill ${task.status}`}>
                  {task.status === 'downloading' && <span className="mini-pulse" />}
                  {statusText[task.status]}
                </span>
              </div>
              <div className="task-meta">
                <span>{task.platform}</span>
                <i />
                <span>{task.kind === 'audio' ? 'MP3' : 'MP4'}</span>
                {total && <><i /><span>{total}</span></>}
                {(task.status === 'downloading' || isPaused) && (
                  <>
                    {downloaded && <><i /><span>{total ? `${downloaded} / ${total}` : downloaded}</span></>}
                    {task.speed && <><i /><span>{task.speed}</span></>}
                    {task.eta && <><i /><span>ETA {task.eta}</span></>}
                  </>
                )}
                {task.filePath && <><i /><span>{task.filePath.split(/[\\/]/).pop()}</span></>}
              </div>
              {(isRunning || isPaused) && (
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
              {task.status === 'completed' ? <Check size={16} strokeWidth={2} /> : `${Math.round(task.progress)}%`}
            </div>

            <div className="task-actions">
              {task.status === 'completed' && task.filePath && (
                <button type="button" className="icon-button small" title={t.playOpen} onClick={() => onOpen(task.filePath!)}>
                  <Play size={15} strokeWidth={1.8} />
                </button>
              )}
              {task.filePath && (
                <button type="button" className="icon-button small" title={t.showInFolder} onClick={() => onReveal(task.filePath!)}>
                  <FolderOpen size={15} strokeWidth={1.8} />
                </button>
              )}
              {isRunning && (
                <button type="button" className="icon-button small" title={t.pause} onClick={() => onPause(task.id)}>
                  <Pause size={15} strokeWidth={1.8} />
                </button>
              )}
              {isPaused && (
                <button type="button" className="icon-button small" title={t.resume} onClick={() => onResume(task.id)}>
                  <Play size={15} strokeWidth={1.8} />
                </button>
              )}
              {canRetry && (
                <button type="button" className="icon-button small" title={t.retry} onClick={() => onRetry(task)}>
                  <RotateCcw size={15} strokeWidth={1.8} />
                </button>
              )}
              {(isRunning || isPaused) && (
                <button type="button" className="icon-button small danger-hover" title={t.cancel} onClick={() => onCancel(task.id)}>
                  <X size={15} strokeWidth={1.8} />
                </button>
              )}

              <div className="more-menu-wrap" onClick={e => e.stopPropagation()}>
                <button
                  type="button"
                  className="icon-button small"
                  title={t.moreActions}
                  aria-expanded={menuOpen}
                  onClick={() => setOpenMenuId(menuOpen ? null : task.id)}
                >
                  <MoreHorizontal size={15} strokeWidth={1.8} />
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
                    {canRetry && (
                      <button type="button" onClick={() => { setOpenMenuId(null); onRetry(task) }}>
                        <RotateCcw size={14} strokeWidth={1.8} /> {t.retry}
                      </button>
                    )}
                    {!isRunning && !isPaused && onRemove && (
                      <button type="button" className="danger" onClick={() => { setOpenMenuId(null); onRemove(task.id) }}>
                        <Trash2 size={14} strokeWidth={1.8} /> {t.remove}
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        )
      })}
    </div>
  )
}
