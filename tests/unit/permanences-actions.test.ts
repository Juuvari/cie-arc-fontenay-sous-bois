import { describe, it, expect, vi, beforeEach } from 'vitest'

const revalidatePath = vi.fn()
vi.mock('next/cache', () => ({ revalidatePath }))

const rpc = vi.fn()
vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(async () => ({ rpc })),
}))

const { deleteRegistration } = await import('@/app/admin/agenda/permanences-actions')

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

const good = {
  registrationId: '11111111-1111-1111-1111-111111111111',
  eventId: '22222222-2222-2222-2222-222222222222',
  slug: 'prix-general',
}

describe('deleteRegistration', () => {
  beforeEach(() => {
    rpc.mockReset()
    revalidatePath.mockClear()
  })

  it('rejects a missing registration id before calling the database', async () => {
    const result = await deleteRegistration(formDataFor({ ...good, registrationId: '' }))
    expect(result).toEqual({ error: 'Inscription inconnue.' })
    expect(rpc).not.toHaveBeenCalled()
  })

  it('calls cancel_registration with exactly the one argument it needs', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    await deleteRegistration(formDataFor(good))
    expect(rpc).toHaveBeenCalledTimes(1)
    expect(rpc).toHaveBeenCalledWith('cancel_registration', {
      p_registration_id: good.registrationId,
    })
  })

  it('revalidates the roster and returns no error when the RPC reports success', async () => {
    rpc.mockResolvedValue({ data: true, error: null })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: null })
    expect(revalidatePath).toHaveBeenCalledWith(`/admin/agenda/${good.eventId}/permanences`)
    expect(revalidatePath).toHaveBeenCalledWith(`/agenda/${good.slug}`)
  })

  it('reports a generic failure and revalidates nothing when the RPC returns false', async () => {
    // false means either "not a publisher" or "no such row" — cancel_registration
    // makes the two deliberately indistinguishable so a non-publisher's
    // probe can't learn which. This is the security-relevant branch: it
    // must fail the same way a real error would, not silently succeed.
    rpc.mockResolvedValue({ data: false, error: null })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: 'Suppression impossible.' })
    expect(revalidatePath).not.toHaveBeenCalled()
  })

  it('reports a generic failure and revalidates nothing when the RPC itself errors', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValue({ data: null, error: { code: '42501', message: 'permission denied' } })
    const result = await deleteRegistration(formDataFor(good))
    expect(result).toEqual({ error: 'Suppression impossible.' })
    expect(revalidatePath).not.toHaveBeenCalled()
    errorSpy.mockRestore()
  })
})
