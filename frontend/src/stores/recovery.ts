import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'

export const recovery = reactive({
  autoRecover: false,
  loaded: false,
  busy: false,
  error: '',
  message: '',
})

export async function loadAccountRecovery() {
  recovery.busy = true
  recovery.error = ''
  recovery.message = ''
  try {
    const result = await manage<{ autoRecover?: boolean }>('/local/account-recovery', { timeoutMs: 15_000 })
    if (typeof result.autoRecover !== 'boolean') throw new Error('恢复设置响应无效')
    recovery.autoRecover = result.autoRecover
    recovery.loaded = true
    recovery.busy = false
  } catch (error) {
    recovery.busy = false
    recovery.error = '读取恢复设置失败：' + shortError(error)
  }
}

export async function saveAccountRecovery() {
  recovery.busy = true
  recovery.error = ''
  recovery.message = ''
  try {
    const result = await manage<{ autoRecover?: boolean }>('/local/account-recovery', { method: 'POST', body: { autoRecover: recovery.autoRecover }, timeoutMs: 20_000 })
    if (typeof result.autoRecover !== 'boolean') throw new Error('恢复设置响应无效')
    recovery.autoRecover = result.autoRecover
    recovery.loaded = true
    recovery.busy = false
    recovery.message = '恢复设置已保存，异常账号将保留在号池中。'
  } catch (error) {
    recovery.busy = false
    recovery.error = shortError(error)
  }
}