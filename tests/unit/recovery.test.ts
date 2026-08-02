import { describe, expect, it } from 'vitest'
import { isRecentRecovery, RECOVERY_WINDOW_SECONDS } from '@/lib/recovery'

const NOW = 1_800_000_000

const recovery = (timestamp: number) => [{ method: 'recovery', timestamp }]

describe('isRecentRecovery', () => {
  it('accepts a session created by a recovery link moments ago', () => {
    expect(isRecentRecovery(recovery(NOW - 5), NOW)).toBe(true)
  })

  it('accepts one just inside the window', () => {
    expect(isRecentRecovery(recovery(NOW - RECOVERY_WINDOW_SECONDS + 1), NOW)).toBe(true)
  })

  // The reason the time bound exists at all: amr survives token refresh with
  // its original timestamp, refresh rotation is unbounded, and the session
  // cookie lasts about a year. Without this, a member who opens a reset link
  // on a shared machine and wanders off without signing out leaves the next
  // person able to set a new password indefinitely.
  it('rejects a recovery session left open past the window', () => {
    expect(isRecentRecovery(recovery(NOW - RECOVERY_WINDOW_SECONDS - 1), NOW)).toBe(false)
  })

  it('rejects exactly at the boundary', () => {
    expect(isRecentRecovery(recovery(NOW - RECOVERY_WINDOW_SECONDS), NOW)).toBe(false)
  })

  it('rejects an ordinary password login', () => {
    expect(isRecentRecovery([{ method: 'password', timestamp: NOW }], NOW)).toBe(false)
  })

  it('rejects the other email flows, which are not a reset link', () => {
    for (const method of ['magiclink', 'otp', 'invite', 'email_change', 'oauth']) {
      expect(isRecentRecovery([{ method, timestamp: NOW }], NOW)).toBe(false)
    }
  })

  it('accepts a recovery entry alongside others', () => {
    expect(
      isRecentRecovery(
        [{ method: 'password', timestamp: NOW - 10_000 }, { method: 'recovery', timestamp: NOW }],
        NOW,
      ),
    ).toBe(true)
  })

  // Every malformed shape must fail closed. amr is typed as
  // `AMREntry[] | string[]` in @supabase/auth-js, so the string form is a
  // real possibility rather than a hypothetical one.
  it('fails closed on malformed or missing claims', () => {
    expect(isRecentRecovery(undefined, NOW)).toBe(false)
    expect(isRecentRecovery(null, NOW)).toBe(false)
    expect(isRecentRecovery([], NOW)).toBe(false)
    expect(isRecentRecovery(['recovery'], NOW)).toBe(false)
    expect(isRecentRecovery([null], NOW)).toBe(false)
    expect(isRecentRecovery('recovery', NOW)).toBe(false)
    expect(isRecentRecovery({ method: 'recovery', timestamp: NOW }, NOW)).toBe(false)
    expect(isRecentRecovery([{ method: 'recovery' }], NOW)).toBe(false)
    expect(isRecentRecovery([{ method: 'recovery', timestamp: 'maintenant' }], NOW)).toBe(false)
    expect(isRecentRecovery([{ method: 'recovery', timestamp: NaN }], NOW)).toBe(false)
  })

  // A clock skew that put the timestamp ahead of now would otherwise yield a
  // negative age, which is less than the window and would pass.
  it('rejects a timestamp in the future', () => {
    expect(isRecentRecovery(recovery(NOW + 60), NOW)).toBe(false)
  })
})
