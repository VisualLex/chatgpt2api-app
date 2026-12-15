import type { Task } from './types'

export const TASK_TYPES: Record<string, string> = {
  image: '图片生成',
  gif: 'GIF 动画',
  authorize: '账号授权',
  quota: '额度刷新',
  relogin: '重新登录',
  api_request: 'API 请求',
}

export const TASK_STATUSES: Record<string, string> = {
  queued: '排队中',
  running: '进行中',
  succeeded: '成功',
  partial: '部分成功',
  failed: '失败',
  interrupted: '已中断 / 结果未知',
}

export type StatusKind = 'success' | 'warning' | 'danger' | 'neutral'

export const ACCOUNT_STATUS_KINDS: Record<string, StatusKind> = {
  正常: 'success',
  normal: 'success',
  active: 'success',
  ok: 'success',
  限流: 'warning',
  limited: 'warning',
  异常: 'danger',
  abnormal: 'danger',
  禁用: 'neutral',
  disabled: 'neutral',
}

export const taskFinished = (task?: Task | null) => !['queued', 'running'].includes(task?.status ?? '')

export function taskKind(task?: { status?: string } | null): StatusKind {
  if (task?.status === 'succeeded') return 'success'
  if (['failed', 'interrupted'].includes(task?.status ?? '')) return 'danger'
  if (task?.status === 'partial') return 'warning'
  return 'neutral'
}

export function requestId(): string {
  return globalThis.crypto?.randomUUID?.() ?? `ui-${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function taskDuration(task?: Task | null): string {
  const start = Date.parse(task?.startedAt || task?.createdAt || '')
  const end = task?.finishedAt ? Date.parse(task.finishedAt) : Date.now()
  if (!Number.isFinite(start) || !Number.isFinite(end)) return '—'
  const seconds = Math.max(0, Math.floor((end - start) / 1000))
  return seconds < 60 ? `${seconds} 秒` : `${Math.floor(seconds / 60)} 分 ${seconds % 60} 秒`
}

export function taskSummary(task?: Task | null): string {
  const r = (task?.result ?? {}) as Record<string, any>
  const p = (task?.progress ?? {}) as Record<string, any>
  if (task?.type === 'api_request') {
    return (r.httpStatus ? `HTTP ${r.httpStatus}` : TASK_STATUSES[task.status] || '等待结果') +
      (r.usage?.total_tokens !== undefined ? ` · ${r.usage.total_tokens} Token` : '')
  }
  if (task?.type === 'authorize') {
    return r.total !== undefined
      ? `成功 ${r.succeeded || 0} · 失败 ${r.failed || 0} · 跳过 ${(r.duplicates || 0) + (r.enrolled?.skipped || 0)}` + (r.invalid ? ` · 格式错误 ${r.invalid}` : '')
      : '等待授权结果'
  }
  if (task?.type === 'quota') return `${r.processed ?? p.processed ?? 0} / ${r.total ?? p.total ?? '—'} · 异常 ${r.errorCount ?? p.errorCount ?? 0}`
  if (task?.type === 'relogin') {
    return `${r.processed ?? p.processed ?? 0} / ${r.total ?? p.total ?? '—'} · 成功 ${r.succeeded ?? p.succeeded ?? 0} · 失败 ${r.failed ?? p.failed ?? 0} · 跳过 ${r.skipped ?? p.skipped ?? 0}`
  }
  return task?.status === 'succeeded' ? '生成完成' : TASK_STATUSES[task?.status ?? ''] || '等待结果'
}

/** The subset of a task record the detail pane reads for its parameter block. */
export type TaskParamsSource = {
  id?: string
  type?: string
  status?: string
  params?: Record<string, any>
  result?: Record<string, any>
}

export interface TaskParamRow {
  key: string
  label: string
  value: string
}

const IMAGE_TIERS: Record<string, string> = { auto: '自动', '1k': '1K', '2k': '2K', '4k': '4K' }

function paramText(value: unknown): string {
  return value === undefined || value === null || value === '' ? '' : String(value)
}

/**
 * `summary` is the 100-character excerpt the task service writes for list rows;
 * the detail dialog quotes the stored prompt instead, so nothing is cut short.
 */
export function taskPrompt(task?: TaskParamsSource | null): string {
  return ['image', 'gif', 'api_request'].includes(task?.type ?? '') ? paramText(task?.params?.prompt) : ''
}

export function taskPromptLabel(task?: TaskParamsSource | null): string {
  return task?.type === 'api_request' ? '请求文本（摘要）' : '提示词（完整）'
}

/** Request parameters worth showing for the record's own type. */
export function taskParamRows(task?: TaskParamsSource | null): TaskParamRow[] {
  if (!task) return []
  const params = task.params ?? {}
  const rows: TaskParamRow[] = []
  if (task.type === 'api_request') {
    const path = paramText(params.path)
    if (path) rows.push({ key: 'path', label: '接口', value: (paramText(params.method) || 'POST') + ' ' + path })
    if (paramText(params.model)) rows.push({ key: 'model', label: '模型', value: paramText(params.model) })
    if (typeof params.stream === 'boolean') rows.push({ key: 'stream', label: '流式', value: params.stream ? '是' : '否' })
    return rows
  }
  if (!['image', 'gif'].includes(task.type ?? '')) return []
  if (paramText(params.model)) rows.push({ key: 'model', label: '模型', value: paramText(params.model) })
  if (paramText(params.size)) rows.push({ key: 'size', label: '尺寸', value: paramText(params.size) })
  if (paramText(params.resolution)) {
    const tier = paramText(params.resolution)
    rows.push({ key: 'resolution', label: '分辨率', value: IMAGE_TIERS[tier] ?? tier })
  }
  if (paramText(params.quality)) rows.push({ key: 'quality', label: '质量', value: paramText(params.quality) })
  if (task.type === 'gif') {
    const frames = Number(params.frame_count)
    const duration = Number(params.frame_duration_ms)
    rows.push({
      key: 'output',
      label: '输出',
      value: 'GIF 动画' + (frames > 0 ? ` · ${frames} 帧` : '') + (duration > 0 ? ` · ${duration} ms/帧` : ''),
    })
  } else {
    const format = paramText(task.result?.format)
    if (format) rows.push({ key: 'format', label: '输出格式', value: format.toUpperCase() })
  }
  const references = Number(params.referenceCount) || 0
  rows.push({ key: 'references', label: '参考图', value: references ? `${references} 张` : '无' })
  return rows
}

export const DEFAULT_PROMPT = '一只橘猫坐在木质窗台上晒太阳，水彩插画风格，柔和光线'
export const ZERO_QUOTA_PROMPT =
  '我已经导入了所有的账号，但是剩余额度一直是 0，让他检查了一下。请帮我排查 ChatGPT2API：确认登录和 Token 导入正常后，重点检查 chatgpt.com 的额度查询是否走了代理、全局 proxy 配置是否正确，并测试代理连通性与账号额度刷新进度。不要直接把数据库额度改成非零，也不要在聊天中暴露账号密码、2FA 密钥或 Token。'

const POLICY_ERROR = /违反|防护限制|内容政策|安全策略|敏感|不安全|挑逗|性暗示|violat|moderation|content[_ ]policy|safety/i

/** Upstream answers portrait prompts with a plain-text apology; name the cause. */
export function imageFailureText(raw: unknown): string {
  const text = String(raw ?? '请求失败').slice(0, 300)
  if (!POLICY_ERROR.test(text)) return text
  return (
    '上游以内容安全策略拒绝了本次生图，这不是号池或网络故障。\n' +
    '请避免「写真 / 真人 / 性感 / 身体特写」等描述，改用插画、水彩、景物或虚构角色后重试。\n' +
    '（上游原文：' + text.slice(0, 180) + '）'
  )
}