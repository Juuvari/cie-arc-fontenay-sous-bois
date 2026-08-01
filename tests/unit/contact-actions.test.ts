import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => new Map([['x-forwarded-for', '203.0.113.4']])),
}))

const isRateLimited = vi.fn(async () => false)
vi.mock('@/lib/rate-limit', () => ({
  hashIp: vi.fn(() => 'hashed'),
  isRateLimited,
}))

const sendContactMessage = vi.fn(async () => ({ ok: true }))
vi.mock('@/lib/email', () => ({ sendContactMessage }))

const { submitContact } = await import('@/app/(public)/contacts/actions')

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

describe('submitContact', () => {
  const originalSalt = process.env.RATE_LIMIT_SALT

  beforeEach(() => {
    process.env.RATE_LIMIT_SALT = 'un-sel-de-test'
  })

  afterEach(() => {
    process.env.RATE_LIMIT_SALT = originalSalt
  })

  it('throws instead of hashing with a hardcoded fallback salt when unset', async () => {
    delete process.env.RATE_LIMIT_SALT

    await expect(
      submitContact(
        formDataFor({ name: 'Alex', email: 'alex@example.test', message: 'Bonjour' }),
      ),
    ).rejects.toThrow(/RATE_LIMIT_SALT/)
  })

  it('rejects a malformed email address server-side', async () => {
    const result = await submitContact(
      formDataFor({ name: 'Alex', email: 'pas-une-adresse', message: 'Bonjour' }),
    )
    expect(result).toEqual({ error: 'Adresse e-mail invalide.' })
  })

  it('accepts a valid submission', async () => {
    const result = await submitContact(
      formDataFor({ name: 'Alex', email: 'alex@example.test', message: 'Bonjour' }),
    )
    expect(result).toEqual({ sent: true })
  })
})
