import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'

const selectMock = vi.fn()
const insertMock = vi.fn()
const fromMock = vi.fn()
const eqMock = vi.fn()
const gteMock = vi.fn()

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: fromMock,
  }),
}))

function countResult(count: number | null, error: unknown = null) {
  gteMock.mockResolvedValueOnce({ count, error })
  return {
    eq: eqMock,
  }
}

describe('isRegistrationRateLimited', () => {
  beforeEach(() => {
    vi.resetModules()
    selectMock.mockReset()
    insertMock.mockReset()
    fromMock.mockReset()
    eqMock.mockReset()
    gteMock.mockReset()
    insertMock.mockResolvedValue({ error: null })
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321'
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'test-service-key'

    // Set up the mock chain: from().select().eq().gte() and from().insert()
    fromMock.mockReturnValue({
      select: selectMock,
      insert: insertMock,
    })
    selectMock.mockReturnValue({
      eq: eqMock,
    })
    eqMock.mockReturnValue({
      gte: gteMock,
    })
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('allows a caller under the limit, and records the attempt', async () => {
    countResult(2)
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(false)

    // Verify the query was constructed correctly
    expect(fromMock).toHaveBeenCalledWith('registration_rate_limit')
    expect(selectMock).toHaveBeenCalledWith('id', { count: 'exact', head: true })
    expect(eqMock).toHaveBeenCalledWith('hashed_ip', 'hash')
    expect(insertMock).toHaveBeenCalledOnce()
    expect(insertMock).toHaveBeenCalledWith({ hashed_ip: 'hash' })
  })

  it('refuses a caller at the limit, and records nothing more', async () => {
    countResult(5)
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)

    // Verify the query was constructed correctly
    expect(fromMock).toHaveBeenCalledWith('registration_rate_limit')
    expect(selectMock).toHaveBeenCalledWith('id', { count: 'exact', head: true })
    expect(eqMock).toHaveBeenCalledWith('hashed_ip', 'hash')
    expect(insertMock).not.toHaveBeenCalled()
  })

  it('FAILS CLOSED when the counter is unreachable', async () => {
    // The opposite of lib/rate-limit.ts, deliberately. A session filled with
    // junk under a hard cap costs real archers real places.
    countResult(null, { message: 'boom' })
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)

    // Verify the query was attempted
    expect(fromMock).toHaveBeenCalledWith('registration_rate_limit')
    expect(selectMock).toHaveBeenCalledWith('id', { count: 'exact', head: true })
  })

  it('fails closed when the attempt cannot be recorded', async () => {
    countResult(0)
    insertMock.mockResolvedValue({ error: { message: 'boom' } })
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')
    expect(await isRegistrationRateLimited('hash')).toBe(true)

    // Verify the insert was attempted with the correct arguments
    expect(insertMock).toHaveBeenCalledOnce()
    expect(insertMock).toHaveBeenCalledWith({ hashed_ip: 'hash' })
  })

  it('honours an explicit window and maximum', async () => {
    countResult(3)
    const { isRegistrationRateLimited } = await import('@/lib/registration-rate-limit')

    // Use a distinctive window of 15 minutes to catch if the implementation ignores it
    const beforeCall = Date.now()
    expect(await isRegistrationRateLimited('hash', 15, 3)).toBe(true)

    // Verify that gte was called with correct column name and timestamp
    expect(gteMock).toHaveBeenCalledOnce()
    const [columnName, sinceArg] = gteMock.mock.calls[0]
    expect(columnName).toBe('created_at')

    const sinceTime = new Date(sinceArg).getTime()

    // The since time should be 15 minutes before the call, with a tolerance of a few seconds
    const expectedSinceTime = beforeCall - (15 * 60_000)
    const timeDiff = Math.abs(sinceTime - expectedSinceTime)
    expect(timeDiff).toBeLessThan(3000) // Within 3 seconds of expected

    // Also verify max parameter was used
    expect(eqMock).toHaveBeenCalledWith('hashed_ip', 'hash')
  })
})
