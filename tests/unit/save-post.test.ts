import { describe, it, expect, vi, beforeEach } from 'vitest'

const getUser = vi.fn(async () => ({ data: { user: { id: 'author-1' } } }))

let currentPost: { status: string; published_at: string | null } | null = null
let updatePayload: Record<string, unknown> | null = null

const maybeSingle = vi.fn(async () => ({ data: currentPost }))
const selectEq = vi.fn(() => ({ maybeSingle }))
const select = vi.fn(() => ({ eq: selectEq }))

const updateEq = vi.fn(async () => ({ error: null }))
const update = vi.fn((payload: Record<string, unknown>) => {
  updatePayload = payload
  return { eq: updateEq }
})

const from = vi.fn(() => ({ select, update }))

vi.mock('@/lib/supabase/server', () => ({
  createServerClient: vi.fn(async () => ({
    auth: { getUser },
    from,
  })),
}))

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: vi.fn() }))

const { savePost } = await import('@/app/admin/articles/actions')

function formDataFor(fields: Record<string, string>) {
  const formData = new FormData()
  for (const [key, value] of Object.entries(fields)) formData.set(key, value)
  return formData
}

describe('savePost — published_at on edit', () => {
  beforeEach(() => {
    updatePayload = null
  })

  it('stamps published_at on the draft→published transition', async () => {
    currentPost = { status: 'draft', published_at: null }

    await savePost(
      formDataFor({
        id: 'post-1',
        title: 'Titre',
        excerpt: 'Chapô',
        status: 'published',
        content: '{}',
      }),
    )

    expect(updatePayload?.published_at).not.toBeNull()
  })

  it('preserves published_at on a published→published edit', async () => {
    const original = new Date(Date.now() - 90 * 24 * 3600_000).toISOString()
    currentPost = { status: 'published', published_at: original }

    await savePost(
      formDataFor({
        id: 'post-1',
        title: 'Titre corrigé',
        excerpt: 'Chapô',
        status: 'published',
        content: '{}',
      }),
    )

    expect(updatePayload?.published_at).toBe(original)
  })

  it('clears published_at when returning a published post to draft', async () => {
    currentPost = {
      status: 'published',
      published_at: new Date().toISOString(),
    }

    await savePost(
      formDataFor({
        id: 'post-1',
        title: 'Titre',
        excerpt: 'Chapô',
        status: 'draft',
        content: '{}',
      }),
    )

    expect(updatePayload?.published_at).toBeNull()
  })
})
