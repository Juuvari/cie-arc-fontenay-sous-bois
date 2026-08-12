import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Map([['x-forwarded-for', '203.0.113.4']])),
}))

const revalidatePath = vi.fn()
vi.mock('next/cache', () => ({ revalidatePath }))

const hashIp = vi.fn(() => 'hashed')
vi.mock('@/lib/rate-limit', () => ({ hashIp }))

const isRegistrationRateLimited = vi.fn(async () => false)
vi.mock('@/lib/registration-rate-limit', () => ({ isRegistrationRateLimited }))

const sendRegistrationEmail = vi.fn(async () => ({ ok: true }))
vi.mock('@/lib/registration-email', () => ({
  registrationEmail: vi.fn((args: { eventTitle: string }) => ({
    subject: `Inscription confirmée — ${args.eventTitle}`,
    text: 'corps du courriel',
  })),
  sendRegistrationEmail,
}))

// Exposes ONLY `rpc`, deliberately. If the action ever queried capacity
// itself (e.g. `.from('event_sessions')...`) before or instead of calling
// register_for_session, that call would throw here with "is not a
// function" rather than silently succeeding — this doubles as the guard
// against the action re-deciding what only the database function may
// decide.
const rpc = vi.fn()
vi.mock('@supabase/supabase-js', () => ({
  createClient: vi.fn(() => ({ rpc })),
}))

const { registerForSession } = await import(
  '@/app/(public)/(vie-de-la-compagnie)/agenda/registration-actions'
)

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

const good = {
  sessionId: '11111111-1111-1111-1111-111111111111',
  slug: 'prix-general',
  sessionDate: '2026-05-16',
  slot: 'matin',
  firstName: 'Camille',
  lastName: 'Durand',
  email: 'camille@example.test',
  phone: '06 00 00 00 00',
  club: 'Compagnie de Vincennes',
}

const okResponse = {
  data: {
    result: 'ok',
    session_date: '2026-05-16',
    slot: 'matin',
    event_title: 'Prix général',
  },
  error: null,
}

describe('registerForSession', () => {
  const originalSalt = process.env.RATE_LIMIT_SALT

  beforeEach(() => {
    process.env.RATE_LIMIT_SALT = 'un-sel-de-test'
    rpc.mockReset()
    revalidatePath.mockClear()
    sendRegistrationEmail.mockClear()
    sendRegistrationEmail.mockResolvedValue({ ok: true })
    isRegistrationRateLimited.mockClear()
    isRegistrationRateLimited.mockResolvedValue(false)
  })

  afterEach(() => {
    process.env.RATE_LIMIT_SALT = originalSalt
  })

  it('refuses with a soft, retryable message when the honeypot is filled, and touches nothing', async () => {
    const result = await registerForSession(formDataFor({ ...good, site: 'http://spam.example' }))
    expect(result).toEqual({ error: 'Une erreur est survenue. Réessayez.' })
    expect(rpc).not.toHaveBeenCalled()
    expect(sendRegistrationEmail).not.toHaveBeenCalled()
  })

  it('rejects an unrecognised slot before calling the database', async () => {
    const result = await registerForSession(formDataFor({ ...good, slot: 'soir' }))
    expect('error' in result).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects a missing session id before calling the database', async () => {
    const result = await registerForSession(formDataFor({ ...good, sessionId: '' }))
    expect('error' in result).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('rejects an invalid field before calling the database', async () => {
    const result = await registerForSession(formDataFor({ ...good, email: 'pas-une-adresse' }))
    expect('error' in result).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('throws instead of hashing with a hardcoded fallback salt when unset', async () => {
    delete process.env.RATE_LIMIT_SALT
    await expect(registerForSession(formDataFor(good))).rejects.toThrow(/RATE_LIMIT_SALT/)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('refuses once the rate limiter says so, before calling the database', async () => {
    isRegistrationRateLimited.mockResolvedValueOnce(true)
    const result = await registerForSession(formDataFor(good))
    expect('error' in result).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })

  it('calls register_for_session with exactly the six p_* arguments', async () => {
    rpc.mockResolvedValue(okResponse)
    await registerForSession(formDataFor(good))
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('register_for_session', {
      p_session_id: good.sessionId,
      p_first_name: good.firstName,
      p_last_name: good.lastName,
      p_email: good.email,
      p_phone: good.phone,
      p_club: good.club,
    })
  })

  it('sends no email and revalidates nothing when the result is complet', async () => {
    rpc.mockResolvedValue({
      data: { result: 'complet', session_date: '2026-05-16', slot: 'matin', event_title: 'Prix général' },
      error: null,
    })
    const result = await registerForSession(formDataFor(good))
    expect('error' in result).toBe(true)
    expect(sendRegistrationEmail).not.toHaveBeenCalled()
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('sends no email when the result is doublon', async () => {
    rpc.mockResolvedValue({
      data: { result: 'doublon', session_date: '2026-05-16', slot: 'matin', event_title: 'Prix général' },
      error: null,
    })
    const result = await registerForSession(formDataFor(good))
    expect('error' in result).toBe(true)
    expect(sendRegistrationEmail).not.toHaveBeenCalled()
  })

  it('sends no email when the result is ferme, and the message does not leak whether the session exists', async () => {
    rpc.mockResolvedValue({
      data: { result: 'ferme', session_date: null, slot: null, event_title: null },
      error: null,
    })
    const result = await registerForSession(formDataFor(good))
    expect('error' in result).toBe(true)
    expect(sendRegistrationEmail).not.toHaveBeenCalled()
  })

  it('confirms and revalidates the event page on success', async () => {
    rpc.mockResolvedValue(okResponse)
    const result = await registerForSession(formDataFor(good))
    expect('confirmed' in result).toBe(true)
    expect(sendRegistrationEmail).toHaveBeenCalledTimes(1)
    expect(revalidatePath).toHaveBeenCalledWith(`/agenda/${good.slug}`)
  })

  it('still confirms the registration when the confirmation email fails to send, and says so', async () => {
    rpc.mockResolvedValue(okResponse)
    sendRegistrationEmail.mockResolvedValueOnce({ ok: false })
    const result = await registerForSession(formDataFor(good))
    expect('confirmed' in result && result.confirmed).not.toContain(
      'Un courriel de confirmation vous a été envoyé.',
    )
    expect('confirmed' in result && result.confirmed).toContain('2026')
  })

  it('uses the database-returned date and title for the email, not the form copies', async () => {
    rpc.mockResolvedValue({
      data: {
        result: 'ok',
        // Deliberately different from `good.sessionDate` — simulates a
        // session edited after the page was rendered.
        session_date: '2099-01-01',
        slot: 'apres_midi',
        event_title: 'Titre à jour',
      },
      error: null,
    })
    const result = await registerForSession(formDataFor(good))
    expect('confirmed' in result && result.confirmed).toContain('2099')
    expect('confirmed' in result && result.confirmed).not.toContain('2026-05-16')
  })

  it('logs only the error code, never the error message, on an RPC failure', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValue({
      data: null,
      error: { code: '22P02', message: 'camille@example.test is not a valid uuid' },
    })
    const result = await registerForSession(formDataFor(good))
    expect('error' in result).toBe(true)
    const logged = errorSpy.mock.calls.flat().join(' ')
    expect(logged).not.toContain('camille@example.test')
    errorSpy.mockRestore()
  })

  it('rejects a File posted where a text field is expected, instead of stringifying it', async () => {
    const formData = formDataFor(good)
    formData.set('firstName', new Blob(['x']) as unknown as File)
    const result = await registerForSession(formData)
    expect('error' in result).toBe(true)
    expect(rpc).not.toHaveBeenCalled()
  })
})
