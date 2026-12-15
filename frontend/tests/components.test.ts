import { beforeEach, describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import LoginView from '@/views/LoginView.vue'
import OverviewView from '@/views/OverviewView.vue'
import LongTextBlock from '@/components/LongTextBlock.vue'
import StatusBadge from '@/components/StatusBadge.vue'
import { shell } from '@/stores/shell'
import { health } from '@/stores/health'
import { overview } from '@/stores/overview'

interface Call {
  path: string
  method: string
}

function stubFetch(routes: (call: Call) => unknown) {
  const calls: Call[] = []
  const fn = (async (url: string, options: RequestInit = {}) => {
    // Admin-envelope calls carry {path, method, body}; session calls do not.
    const raw = options.body ? (JSON.parse(String(options.body)) as Partial<Call> & { path?: string }) : null
    const call: Call =
      raw && 'path' in raw
        ? { path: String(raw.path), method: String(raw.method ?? 'GET') }
        : { path: url, method: options.method ?? 'GET' }
    calls.push(call)
    const value = routes(call)
    if (value instanceof Response) return value
    return new Response(JSON.stringify(value ?? {}), { status: 200, headers: { 'content-type': 'application/json' } })
  }) as unknown as typeof fetch
  return { fn, calls }
}

const FULL_PROMPT = [
  '一只橘猫坐在木质窗台上晒太阳，水彩插画风格，柔和光线。',
  '画面细节：窗台木纹清晰可见，窗外是虚化的城市远景与午后逆光。',
  '构图：主体居中偏右，左侧留白，画面比例 16:9。',
  '色彩：以米白、浅木色、暖橙色为主，避免高饱和的荧光色。',
].join('\n')

beforeEach(() => {
  localStorage.clear()
  shell.authenticated = null
  shell.busy = false
  shell.message = ''
  shell.runtime = null
  shell.tab = 'overview'
  health.data = null
  health.error = ''
  health.updatedAt = 0
  overview.items = []
  overview.loaded = false
  overview.loading = true
  overview.error = ''
  overview.activeCount = null
})

describe('LoginView', () => {
  it('posts the pasted token and flips the session state', async () => {
    shell.authenticated = false
    const { fn } = stubFetch(call => {
      expect(call.path).toBe('/api/session')
      expect(call.method).toBe('POST')
      return { authenticated: true }
    })
    globalThis.fetch = fn
    const wrapper = mount(LoginView)
    const input = wrapper.get('#login-token')
    await input.setValue('a'.repeat(64))
    await wrapper.get('form').trigger('submit')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(shell.authenticated).toBe(true)
    wrapper.unmount()
  })
})

describe('StatusBadge', () => {
  it('renders the stamp colour per kind', () => {
    const wrapper = mount(StatusBadge, { props: { kind: 'success' }, slots: { default: '成功' } })
    expect(wrapper.text()).toBe('成功')
    expect(wrapper.element.getAttribute('class')).toContain('text-status-success')
  })
})

describe('LongTextBlock', () => {
  it('quotes every line and reports the exact character count', () => {
    const wrapper = mount(LongTextBlock, { props: { value: FULL_PROMPT, label: '提示词（完整）' } })
    expect(wrapper.text()).toContain('构图：主体居中偏右，左侧留白，画面比例 16:9。')
    expect(wrapper.text()).toContain('共 ' + FULL_PROMPT.length.toLocaleString('zh-CN') + ' 字符')
    wrapper.unmount()
  })

  it('collapses long text behind a scrolling block and expands it on demand', async () => {
    const value = FULL_PROMPT.repeat(4)
    const wrapper = mount(LongTextBlock, { props: { value } })
    const toggle = wrapper.findAll('button').find(button => button.text() === '展开全部')
    expect(toggle).toBeTruthy()
    expect(wrapper.get('p').classes()).toContain('max-h-52')
    await toggle!.trigger('click')
    expect(wrapper.get('p').classes()).not.toContain('max-h-52')
    expect(wrapper.findAll('button').some(button => button.text() === '收起')).toBe(true)
    // The full value stays in the DOM whether collapsed or expanded.
    expect(wrapper.get('p').text()).toBe(value)
    wrapper.unmount()
  })
})

describe('OverviewView', () => {
  it('renders ledger stats from the health snapshot and recent tasks', async () => {
    shell.runtime = { phase: 'ready', baseUrl: 'http://127.0.0.1:38650', apiBaseUrl: 'http://127.0.0.1:38650/v1' }
    // The health envelope nests the account summary under `accounts`.
    health.data = { version: '0.6.2', accounts: { active: 20, total: 1411, total_quota: 477, limited: 1, abnormal: 0, disabled: 0, total_success: 900, total_fail: 3 } }
    health.updatedAt = Date.now()
    overview.loaded = true
    overview.loading = false
    overview.items = [
      { id: 't1', type: 'image', status: 'succeeded', summary: '一只橘猫', createdAt: '2026-11-08T20:56:00.000Z' },
    ]
    overview.activeCount = 2
    const { fn } = stubFetch(call => {
      if (call.path.startsWith('/local/tasks?pageSize=5')) return { items: overview.items }
      if (call.path.includes('status=queued')) return { total: 1 }
      if (call.path.includes('status=running')) return { total: 1 }
      return {}
    })
    globalThis.fetch = fn
    const wrapper = mount(OverviewView)
    await new Promise(resolve => setTimeout(resolve, 0))
    const text = wrapper.text()
    expect(text).toContain('运行总览')
    expect(text).toContain('1,411')
    expect(text).toContain('477')
    expect(text).toContain('一只橘猫')
    // An imported pool must not show the first-use onboarding card.
    expect(text).not.toContain('开始使用本机号池')
    wrapper.unmount()
  })

  it('shows the onboarding card only when a health check confirms an empty pool', async () => {
    shell.runtime = { phase: 'ready', baseUrl: 'http://127.0.0.1:38650', apiBaseUrl: 'http://127.0.0.1:38650/v1' }
    const { fn } = stubFetch(() => ({}))
    globalThis.fetch = fn
    // Before the first health response lands, the pool state is unknown: no card.
    health.data = null
    let wrapper = mount(OverviewView)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(wrapper.text()).not.toContain('开始使用本机号池')
    wrapper.unmount()
    // A confirmed empty pool shows the card.
    health.data = { accounts: { total: 0, active: 0 } }
    wrapper = mount(OverviewView)
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(wrapper.text()).toContain('开始使用本机号池')
    wrapper.unmount()
  })
})