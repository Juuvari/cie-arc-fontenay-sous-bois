import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

const selectMock = vi.fn()
const insertMock = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: () => ({
      select: selectMock,
      insert: insertMock,
    }),
  }),
}))

function countResult(count: number | null, error: unknown = null) {
  return {
    eq: () => ({ gte: () => Promise.resolve({ count, error }) }),
  }
}

describe('isRegistrationRateLimited', () => {
  beforeEach(() => {
    vi.resetModules()
    selectMock.mockReset()
    insertMock.mockReset()
    insertMock.mockResolvedValue({ error: null })
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('allows a caller under the limit, and records the attempt', async () => {
    selectMock.mockReturnValue(countResult(2))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(false)
    expect(insertMock).toHaveBeenCalledOnce()
  })

  it('refuses a caller at the limit, and records nothing more', async () => {
    selectMock.mockReturnValue(countResult(5))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('FAILS CLOSED when the counter is unreachable', async () => {
    // The opposite of lib/rate-limit.ts, deliberately. A session filled with
    // junk under a hard cap costs real archers real places.
    selectMock.mockReturnValue(countResult(null, { message: 'boom' }))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
  })

  it('fails closed when the attempt cannot be recorded', async () => {
    selectMock.mockReturnValue(countResult(0))
    insertMock.mockResolvedValue({ error: { message: 'boom' } })
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)
  })

  it('honours an explicit window and maximum', async () => {
    selectMock.mockReturnValue(countResult(3))
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash', 60, 3)).toBe(true)
  })
})
