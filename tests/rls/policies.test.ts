import { describe, it, expect, beforeAll } from 'vitest'
import { anonClient, seedPosts } from './helpers'

beforeAll(async () => {
  await seedPosts()
})

describe('anonymous read access to posts', () => {
  it('returns published posts', async () => {
    const { data } = await anonClient().from('posts').select('slug')
    expect(data?.map((row) => row.slug)).toContain('post-publie')
  })

  it('never returns drafts', async () => {
    const { data } = await anonClient().from('posts').select('slug')
    expect(data?.map((row) => row.slug)).not.toContain('post-brouillon')
  })

  it('never returns posts scheduled for the future', async () => {
    const { data } = await anonClient().from('posts').select('slug')
    expect(data?.map((row) => row.slug)).not.toContain('post-programme')
  })

  it('returns nothing when asking for a draft by slug', async () => {
    const { data } = await anonClient()
      .from('posts')
      .select('slug')
      .eq('slug', 'post-brouillon')
    expect(data).toEqual([])
  })
})

describe('anonymous write access is refused', () => {
  it('cannot insert a post', async () => {
    const { error } = await anonClient()
      .from('posts')
      .insert({ slug: 'intrus', title: 'Intrus' })
    expect(error).not.toBeNull()
  })

  it('cannot update a published post', async () => {
    const { data } = await anonClient()
      .from('posts')
      .update({ title: 'Détourné' })
      .eq('slug', 'post-publie')
      .select()
    expect(data ?? []).toEqual([])
  })

  it('cannot delete a post', async () => {
    const { data } = await anonClient()
      .from('posts')
      .delete()
      .eq('slug', 'post-publie')
      .select()
    expect(data ?? []).toEqual([])

    const { data: still } = await anonClient()
      .from('posts')
      .select('slug')
      .eq('slug', 'post-publie')
    expect(still).toHaveLength(1)
  })

  it('cannot insert a gallery album', async () => {
    const { error } = await anonClient()
      .from('gallery_albums')
      .insert({ slug: 'intrus', title: 'Intrus' })
    expect(error).not.toBeNull()
  })
})
