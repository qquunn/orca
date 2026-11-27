import { describe, expect, it } from 'vitest'
import { AUTO_PULL_INTERVALS, sanitizeAutoPullInterval } from './git-auto-pull'

describe('sanitizeAutoPullInterval', () => {
  it('keeps every declared interval', () => {
    for (const interval of AUTO_PULL_INTERVALS) {
      expect(sanitizeAutoPullInterval(interval)).toBe(interval)
    }
  })

  it('rejects unknown or malformed values', () => {
    expect(sanitizeAutoPullInterval('2m')).toBeUndefined()
    expect(sanitizeAutoPullInterval('')).toBeUndefined()
    expect(sanitizeAutoPullInterval(1)).toBeUndefined()
    expect(sanitizeAutoPullInterval(null)).toBeUndefined()
    expect(sanitizeAutoPullInterval(undefined)).toBeUndefined()
  })
})
