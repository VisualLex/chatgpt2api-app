import { reactive } from 'vue'
import { manage } from '@/lib/api'
import { shortError } from '@/lib/format'

export interface ProxyTestResult {
  ok?: boolean
  status?: number
  latency_ms?: number
  error?: string
}

export const proxy = reactive({
  url: '',
  draft: '',
  configured: false,
  hasCredentials: false,
  busy: false,
  error: '',
  message: '',
  test: null as ProxyTestResult | null,
})

export async function loadProxy() {
  try {
    const result = await manage<{ url?: string; configured?: boolean; hasCredentials?: boolean }>('/local/proxy', { timeoutMs: 15_000 })
    proxy.url = result.url || ''
    proxy.draft = result.url || ''
    proxy.configured = !!result.configured
    proxy.hasCredentials = !!result.hasCredentials
    proxy.error = ''
  } catch (error) {
    proxy.error = '读取代理配置失败：' + shortError(error)
  }
}

export async function saveProxy() {
  proxy.busy = true
  proxy.error = ''
  proxy.message = ''
  proxy.test = null
  try {
    const result = await manage<{ url?: string; configured?: boolean }>('/local/proxy', { method: 'POST', body: { url: proxy.draft.trim() }, timeoutMs: 20_000 })
    proxy.busy = false
    proxy.url = result.url || ''
    proxy.draft = result.url || ''
    proxy.configured = !!result.configured
    proxy.hasCredentials = false
    proxy.message = '代理已保存。请点击“全部刷新额度”重新查询账号，代理需保持开启。'
  } catch (error) {
    proxy.busy = false
    proxy.error = shortError(error)
  }
}

export async function testProxy() {
  proxy.busy = true
  proxy.error = ''
  proxy.message = ''
  proxy.test = null
  try {
    const response = await manage<{ result?: ProxyTestResult }>('/local/proxy/test', { method: 'POST', body: { url: proxy.draft.trim() }, timeoutMs: 35_000 })
    proxy.busy = false
    proxy.test = response?.result || null
  } catch (error) {
    proxy.busy = false
    proxy.error = shortError(error)
  }
}