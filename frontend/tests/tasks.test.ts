import { describe, expect, it } from 'vitest'
import {
  imageFailureText,
  requestId,
  taskDuration,
  taskFinished,
  taskKind,
  taskParamRows,
  taskPrompt,
  taskPromptLabel,
  taskSummary,
} from '@/lib/tasks'

describe('taskFinished / taskKind', () => {
  it('treats queued and running as unfinished', () => {
    expect(taskFinished({ id: '1', type: 'image', status: 'queued' })).toBe(false)
    expect(taskFinished({ id: '1', type: 'image', status: 'running' })).toBe(false)
    expect(taskFinished({ id: '1', type: 'image', status: 'succeeded' })).toBe(true)
    expect(taskKind({ status: 'succeeded' })).toBe('success')
    expect(taskKind({ status: 'partial' })).toBe('warning')
    expect(taskKind({ status: 'failed' })).toBe('danger')
    expect(taskKind({ status: 'interrupted' })).toBe('danger')
    expect(taskKind({ status: 'queued' })).toBe('neutral')
  })
})

describe('requestId', () => {
  it('produces a uuid or a fallback token', () => {
    expect(requestId()).toMatch(/^[0-9a-f-]{36}$/i)
  })
})

describe('taskDuration', () => {
  it('renders seconds, minutes and dashes', () => {
    expect(taskDuration({ id: '1', type: 'image', status: 'succeeded', createdAt: '2026-11-08T20:56:00.000Z', finishedAt: '2026-11-08T20:56:42.000Z' })).toBe('42 秒')
    expect(taskDuration({ id: '1', type: 'image', status: 'succeeded', createdAt: '2026-11-08T20:56:00.000Z', finishedAt: '2026-11-08T21:03:05.000Z' })).toBe('7 分 5 秒')
    expect(taskDuration({ id: '1', type: 'image', status: 'queued' })).toBe('—')
  })
})

describe('taskSummary', () => {
  it('summarizes every task family like the legacy panel', () => {
    expect(taskSummary({ id: '1', type: 'api_request', status: 'succeeded', result: { httpStatus: 200, usage: { total_tokens: 321 } } })).toBe('HTTP 200 · 321 Token')
    expect(taskSummary({ id: '1', type: 'authorize', status: 'succeeded', result: { total: 3, succeeded: 2, failed: 1, duplicates: 1, invalid: 0 } })).toBe('成功 2 · 失败 1 · 跳过 1')
    expect(taskSummary({ id: '1', type: 'quota', status: 'succeeded', result: { processed: 10, total: 12, errorCount: 2 } })).toBe('10 / 12 · 异常 2')
    expect(taskSummary({ id: '1', type: 'relogin', status: 'partial', result: { processed: 5, total: 8, succeeded: 4, failed: 1, skipped: 0 } })).toBe('5 / 8 · 成功 4 · 失败 1 · 跳过 0')
    expect(taskSummary({ id: '1', type: 'image', status: 'succeeded' })).toBe('生成完成')
    expect(taskSummary({ id: '1', type: 'image', status: 'running' })).toBe('进行中')
  })
})

describe('taskPrompt / taskParamRows', () => {
  const prompt = [
    '一只橘猫坐在木质窗台上晒太阳，水彩插画风格，柔和光线。',
    '画面细节：窗台木纹清晰可见，窗外是虚化的城市远景与午后逆光。',
    '构图：主体居中偏右，左侧留白，画面比例 16:9。',
    '色彩：以米白、浅木色、暖橙色为主，避免高饱和的荧光色。',
  ].join('\n')
  const image = {
    id: '1',
    type: 'image',
    status: 'succeeded',
    summary: prompt.slice(0, 100),
    params: { prompt, model: 'gpt-image-2', size: '1536x1024', resolution: '2k', quality: 'high', referenceCount: 2, referenceFiles: [{ id: 'a' }, { id: 'b' }] },
    result: { format: 'png' },
  }

  it('quotes the stored prompt while the summary stops at 100 characters', () => {
    expect(image.summary.length).toBe(100)
    expect(taskPrompt(image)).toBe(prompt)
    expect(taskPrompt({ ...image, type: 'api_request' })).toBe(prompt)
    // Account tasks carry opaque references, not a prompt.
    expect(taskPrompt({ ...image, type: 'quota' })).toBe('')
    expect(taskPrompt({ type: 'image', status: 'succeeded' })).toBe('')
    expect(taskPromptLabel({ type: 'api_request' })).toBe('请求文本（摘要）')
    expect(taskPromptLabel({ type: 'image' })).toBe('提示词（完整）')
    expect(taskPromptLabel({ type: 'gif' })).toBe('提示词（完整）')
  })

  it('lists image parameters in ledger order', () => {
    expect(taskParamRows(image)).toEqual([
      { key: 'model', label: '模型', value: 'gpt-image-2' },
      { key: 'size', label: '尺寸', value: '1536x1024' },
      { key: 'resolution', label: '分辨率', value: '2K' },
      { key: 'quality', label: '质量', value: 'high' },
      { key: 'format', label: '输出格式', value: 'PNG' },
      { key: 'references', label: '参考图', value: '2 张' },
    ])
  })

  it('describes GIF frames and the missing reference images', () => {
    const rows = taskParamRows({
      id: '2',
      type: 'gif',
      status: 'succeeded',
      params: { prompt: '猫跑过草地', model: 'gpt-image-2.6', size: 'auto', output_format: 'gif', frame_count: 9, frame_duration_ms: 200 },
      result: { format: 'gif' },
    })
    expect(rows).toContainEqual({ key: 'output', label: '输出', value: 'GIF 动画 · 9 帧 · 200 ms/帧' })
    expect(rows).toContainEqual({ key: 'references', label: '参考图', value: '无' })
  })

  it('shows endpoint, model and streaming for API requests', () => {
    expect(taskParamRows({
      id: '3',
      type: 'api_request',
      status: 'succeeded',
      params: { method: 'POST', path: '/v1/responses', model: 'gpt-5', stream: true, prompt: '你好' },
      result: { httpStatus: 200 },
    })).toEqual([
      { key: 'path', label: '接口', value: 'POST /v1/responses' },
      { key: 'model', label: '模型', value: 'gpt-5' },
      { key: 'stream', label: '流式', value: '是' },
    ])
  })

  it('shows no request parameters for account tasks', () => {
    expect(taskParamRows({ id: '4', type: 'quota', status: 'succeeded', params: { refs: ['a', 'b'] } })).toEqual([])
    expect(taskParamRows({ id: '5', type: 'authorize', status: 'succeeded', params: { ids: ['a'] } })).toEqual([])
    expect(taskParamRows(null)).toEqual([])
  })
})

describe('imageFailureText', () => {
  it('names the content policy when upstream apologises and passes others through', () => {
    const policy = imageFailureText('request failed: content_policy_violation — 该描述违反了防护限制')
    expect(policy).toContain('上游以内容安全策略拒绝了本次生图')
    expect(policy).toContain('（上游原文：')
    expect(imageFailureText('服务请求超时')).toBe('服务请求超时')
  })
})