import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'
import { submitTask } from '@/lib/taskClient'
import type { CredentialItem } from '@/lib/types'
import { listAccounts } from './accounts'

export const credentials = reactive({
  items: [] as CredentialItem[],
  text: '',
  busy: false,
  taskId: '',
  feedback: null as Record<string, any> | null,
  error: '',
})

export async function listCredentials() {
  try {
    const result = await manage<{ items?: CredentialItem[] }>('/local/credential-vault', { timeoutMs: 15_000 })
    credentials.items = Array.isArray(result?.items) ? result.items : []
    credentials.error = ''
  } catch (error) {
    credentials.error = shortError(error)
  }
}

export function validateCredentialText(): string | null {
  if (!credentials.text.trim()) return '请输入每行一条的账号文本'
  if (new TextEncoder().encode(credentials.text).length > 1024 * 1024) return '单次导入最多 1MB'
  return null
}

export async function startAuthorization(params: Record<string, unknown>) {
  if (credentials.busy) return
  credentials.busy = true
  credentials.error = ''
  credentials.feedback = null
  try {
    const task = await submitTask('authorize', params)
    credentials.taskId = task.id
    credentials.text = ''
    await listCredentials()
  } catch (error) {
    credentials.error = shortError(error)
    credentials.busy = false
  }
}

export async function importCredentialLines() {
  const invalid = validateCredentialText()
  if (invalid) {
    credentials.error = invalid
    return
  }
  credentials.busy = true
  credentials.error = ''
  credentials.feedback = null
  try {
    const result = await manage<Record<string, any>>('/local/credential-vault', { method: 'POST', body: { text: credentials.text }, timeoutMs: 40_000 })
    credentials.feedback = result
    credentials.text = ''
    await listCredentials()
  } catch (error) {
    credentials.error = shortError(error)
  } finally {
    credentials.busy = false
  }
}

export async function importAndAuthenticate() {
  const invalid = validateCredentialText()
  if (invalid) {
    credentials.error = invalid
    return
  }
  await startAuthorization({ text: credentials.text })
}

export async function authenticateCredential(item: CredentialItem) {
  if (item?.id) await startAuthorization({ id: item.id })
}

export async function authenticateAllCredentials() {
  if (credentials.items.length) await startAuthorization({ all: true })
}

export async function deleteCredential(item: CredentialItem) {
  if (!item?.id) return
  credentials.busy = true
  credentials.error = ''
  try {
    await manage('/local/credential-vault/' + encodeURIComponent(item.id), { method: 'DELETE', timeoutMs: 15_000 })
    await listCredentials()
  } catch (error) {
    credentials.error = shortError(error)
  } finally {
    credentials.busy = false
  }
}

export async function loadCredentialFile(file: File | undefined | null) {
  if (!file) return
  if (file.size > 1024 * 1024) {
    credentials.error = '文本文件超过 1MB'
    return
  }
  try {
    credentials.text = await file.text()
    credentials.feedback = null
    credentials.error = ''
  } catch {
    credentials.error = '文本文件读取失败'
  }
}