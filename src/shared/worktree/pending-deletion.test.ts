import { describe, expect, it } from 'vitest'
import { isPendingDeletionExpired, PENDING_DELETION_GRACE_MS } from './pending-deletion'

const NOW = 1_800_000_000_000

describe('isPendingDeletionExpired', () => {
  it('is false while the grace period has not elapsed', () => {
    expect(isPendingDeletionExpired(NOW, NOW)).toBe(false)
    expect(isPendingDeletionExpired(NOW, NOW + PENDING_DELETION_GRACE_MS - 1)).toBe(false)
  })

  it('is true exactly once the grace period elapses', () => {
    expect(isPendingDeletionExpired(NOW, NOW + PENDING_DELETION_GRACE_MS)).toBe(true)
  })

  it('treats an unset marker as never expired', () => {
    expect(isPendingDeletionExpired(undefined, NOW)).toBe(false)
  })
})
