import { describe, expect, it } from 'vitest'
import { accountStatus, accountToken, formatKeyDate, maskToken, number, shortError, urlClean } from '@/lib/format'

describe('number', () => {
  it('formats finite values with zh-CN grouping and dashes the rest', () => {
    expect(number(1411)).toBe('1,411')
    expect(number(0)).toBe('0')
    expect(number('abc')).toBe('—')
    expect(number(undefined)).toBe('—')
  })
})

describe('maskToken', () => {
  it('keeps the first five and last four characters', () => {
    expect(maskToken('eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9abc')).toBe('eyJhb••••9abc')
    expect(maskToken('')).toBe('—')
    expect(maskToken(null)).toBe('—')
  })
})

describe('account helpers', () => {
  it('reads ref and normalized status', () => {
    expect(accountToken({ ref: 'abc' })).toBe('abc')
    expect(accountToken({})).toBe('')
    expect(accountStatus({ status: ' 正常 ' })).toBe('正常')
    expect(accountStatus({})).toBe('—')
  })
})

describe('shortError', () => {
  it('prefers the message and caps at 260 characters', () => {
    expect(shortError(new Error('坏了'))).toBe('坏了')
    expect(shortError('字符串')).toBe('字符串')
    expect(shortError(undefined)).toBe('请求失败')
    expect(shortError(new Error('x'.repeat(400)))).toHaveLength(260)
  })
})

describe('formatKeyDate', () => {
  it('formats to minute precision and falls back to a raw slice', () => {
    // Local-time rendering: the same instant may land on either side of midnight.
    const value = formatKeyDate('2026-11-08T20:56:00.000Z')
    expect(value).toMatch(/^2026-11-0[89] \d{2}:\d{2}$/)
    expect(formatKeyDate('2026-11-08T20:56:00Z')).toMatch(/^2026-11-0[89] /)
    expect(formatKeyDate('not-a-date')).toBe('not-a-date')
    expect(formatKeyDate('')).toBe('—')
  })
})

describe('urlClean', () => {
  it('accepts bare origins and rejects anything with paths, userinfo or queries', () => {
    expect(urlClean('http://127.0.0.1:38650')).toBe('http://127.0.0.1:38650')
    expect(urlClean('  https://example.com  ')).toBe('https://example.com')
    expect(urlClean('http://user:pass@example.com')).toBe(null)
    expect(urlClean('http://example.com/v1')).toBe(null)
    expect(urlClean('http://example.com/?a=1')).toBe(null)
    expect(urlClean('file:///etc/passwd')).toBe(null)
    expect(urlClean('nonsense')).toBe(null)
  })
})