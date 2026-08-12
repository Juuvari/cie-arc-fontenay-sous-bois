import { describe, it, expect, vi } from 'vitest'

const rpc = vi.fn()

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(async () => ({ rpc })),
}))

const { loadPublicSessions } = await import('@/lib/public-sessions')

describe('loadPublicSessions', () => {
  it('maps every column list_public_sessions returns, by its actual name', () => {
    // Mapping placesRestantes from a typo'd column (or any other field)
    // would print "undefined places restantes" to a stranger; this pins
    // every field to the RPC's real snake_case name.
    rpc.mockResolvedValueOnce({
      data: [
        {
          id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
          session_date: '2026-05-16',
          slot: 'matin',
          note: 'accueil au pas de tir',
          places_restantes: 3,
        },
      ],
      error: null,
    })

    return loadPublicSessions('event-1').then((result) => {
      expect(result).toEqual({
        sessions: [
          {
            id: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
            sessionDate: '2026-05-16',
            slot: 'matin',
            note: 'accueil au pas de tir',
            placesRestantes: 3,
          },
        ],
        unavailable: false,
      })
      expect(rpc).toHaveBeenCalledWith('list_public_sessions', { p_event_id: 'event-1' })
    })
  })

  it('reports an outage as unavailable, not as an empty list', async () => {
    // list_public_sessions failing must not read the same as "no session is
    // open to the public" — that silently tells a visiting archer the club
    // takes no outside entries at all, the same distinction loadRoster
    // draws for members in lib/rosters.ts.
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'connection refused' } })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await loadPublicSessions('event-1')

    expect(result).toEqual({ sessions: [], unavailable: true })
    errorSpy.mockRestore()
  })

  it('reports a genuinely empty list as available, not unavailable', async () => {
    rpc.mockResolvedValueOnce({ data: [], error: null })

    const result = await loadPublicSessions('event-1')

    expect(result).toEqual({ sessions: [], unavailable: false })
  })

  it('applies no filtering of its own', async () => {
    // list_public_sessions' own WHERE carries s.public_registration; a
    // filter added here — on note, on placesRestantes, on anything — would
    // be a second, driftable definition of the same rule. This asserts the
    // mapped output has exactly as many rows as the RPC returned.
    rpc.mockResolvedValueOnce({
      data: [
        { id: '1', session_date: '2026-05-16', slot: 'matin', note: '', places_restantes: 0 },
        { id: '2', session_date: '2026-05-17', slot: 'apres_midi', note: '', places_restantes: 5 },
      ],
      error: null,
    })

    const result = await loadPublicSessions('event-1')

    expect(result.sessions).toHaveLength(2)
  })
})
