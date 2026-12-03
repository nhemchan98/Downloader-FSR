import { create } from 'zustand'
import type { DownloadTask } from '../../../shared/contracts'

interface DownloadStore {
  tasks: DownloadTask[]
  setTasks: (tasks: DownloadTask[]) => void
  upsert: (task: DownloadTask) => void
  remove: (taskId: string) => void
  clearHistory: () => void
  clearCompleted: () => void
}

export const useDownloadStore = create<DownloadStore>(set => ({
  tasks: [],
  setTasks: tasks => set({ tasks }),
  upsert: task =>
    set(state => ({
      tasks: [task, ...state.tasks.filter(x => x.id !== task.id)].sort((a, b) => b.createdAt - a.createdAt)
    })),
  remove: taskId => set(state => ({ tasks: state.tasks.filter(x => x.id !== taskId) })),
  clearHistory: () =>
    set(state => ({
      tasks: state.tasks.filter(x => ['queued', 'analyzing', 'downloading', 'paused'].includes(x.status))
    })),
  clearCompleted: () =>
    set(state => ({
      tasks: state.tasks.filter(x => x.status !== 'completed')
    }))
}))
