import { describe, it, expect, vi } from 'vitest'

const range = vi.fn()
const order = vi.fn(() => ({ range }))
const select = vi.fn(() => ({ order }))
const from = vi.fn(() => ({ select }))

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(async () => ({ from })),
}))

const { listPublishedPosts } = await import('@/lib/posts')

describe('listPublishedPosts', () => {
  it('degrades to unavailable instead of throwing when the query fails', async () => {
    range.mockResolvedValueOnce({
      data: null,
      count: null,
      error: { message: 'connection refused' },
    })
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const result = await listPublishedPosts()

    expect(result).toEqual({ posts: [], total: 0, unavailable: true })
    expect(errorSpy).toHaveBeenCalledWith('listPublishedPosts: query failed', {
      message: 'connection refused',
    })

    errorSpy.mockRestore()
  })

  it('reports a genuinely empty result as available, not unavailable', async () => {
    range.mockResolvedValueOnce({ data: [], count: 0, error: null })

    const result = await listPublishedPosts()

    expect(result).toEqual({ posts: [], total: 0, unavailable: false })
  })
})
