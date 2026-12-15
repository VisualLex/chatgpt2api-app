import { manage } from './api'
import { requestId } from './tasks'
import type { Task, TaskFile } from './types'

export async function submitTask(type: string, params: Record<string, unknown>): Promise<Task> {
  const response = await manage<{ task?: Task }>('/local/tasks', {
    method: 'POST',
    body: { type, params, requestId: requestId() },
    timeoutMs: 45_000,
  })
  if (!response.task?.id) throw new Error('任务提交未返回任务编号')
  return response.task
}

const fileCache = new Map<string, string>()
const filePending = new Map<string, Promise<string>>()

export function clearTaskFileCache() {
  fileCache.clear()
}

/** b64 result files become data: URLs; at most 8 are kept, like the legacy panel. */
export async function loadTaskFile(file: TaskFile): Promise<string> {
  if (fileCache.has(file.id)) return fileCache.get(file.id) as string
  if (filePending.has(file.id)) return filePending.get(file.id) as Promise<string>
  const pending = (async () => {
    const result = await manage<{ mimeType?: string; b64_json?: string }>('/local/task-files/' + encodeURIComponent(file.id), { timeoutMs: 30_000 })
    if (!/^image\/(png|jpeg|webp|gif)$/.test(result.mimeType ?? '') || !result.b64_json) throw new Error('结果文件不可用')
    const url = `data:${result.mimeType};base64,${result.b64_json}`
    fileCache.set(file.id, url)
    while (fileCache.size > 8) fileCache.delete(fileCache.keys().next().value as string)
    return url
  })()
  filePending.set(file.id, pending)
  try {
    return await pending
  } finally {
    filePending.delete(file.id)
  }
}