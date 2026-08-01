import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { anonClient, seedPosts, createMemberClient, deleteUser } from './helpers'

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

// Every write test above uses the anon role, which has no INSERT/UPDATE/DELETE
// grant on posts at all — so those assertions hold regardless of whether the
// RLS write policy is correct; the grant layer alone would refuse them. This
// block instead uses a signed-in user who is authenticated but not a
// publisher (role stays the 'member' default), which *does* hold table-level
// write grants and is refused only if is_publisher() and the write policy are
// actually doing their job.
describe('a signed-in member (not a publisher) is refused', () => {
  let memberId: string | undefined

  afterAll(async () => {
    if (memberId) await deleteUser(memberId)
  })

  it('cannot insert a post', async () => {
    const { client, userId } = await createMemberClient()
    memberId = userId

    const { error } = await client
      .from('posts')
      .insert({ slug: 'intrus-membre', title: 'Intrus membre' })
    expect(error).not.toBeNull()
  })

  // The column-scoped grant at 0002_rls_policies.sql:31 — `grant update
  // (display_name) on public.profiles to authenticated` — is the only thing
  // stopping any signed-in account from rewriting its own `role` to
  // 'admin'. RLS's row policy alone would happily let a user update their
  // own profiles row; it is the missing column privilege on `role` that
  // Postgres enforces independently. A future
  // `grant update on public.profiles to authenticated` would silently
  // remove this protection with CI green unless this is covered.
  it('cannot self-promote via profiles.role', async () => {
    const { client, userId } = await createMemberClient()
    memberId = userId

    const { error } = await client
      .from('profiles')
      .update({ role: 'admin' })
      .eq('id', userId)
    expect(error).not.toBeNull()
  })

  it('cannot insert a gallery album', async () => {
    const { client, userId } = await createMemberClient()
    memberId = userId

    const { error } = await client
      .from('gallery_albums')
      .insert({ slug: 'intrus-membre-album', title: 'Intrus membre' })
    expect(error).not.toBeNull()
  })

  it('cannot insert a gallery image', async () => {
    const { client, userId } = await createMemberClient()
    memberId = userId

    const { error } = await client
      .from('gallery_images')
      .insert({
        album_id: '00000000-0000-0000-0000-000000000000',
        storage_path: 'intrus/membre.jpg',
        width: 1,
        height: 1,
      })
    expect(error).not.toBeNull()
  })
})

describe('anonymous storage upload is refused', () => {
  it('cannot upload to the media bucket', async () => {
    const { error } = await anonClient()
      .storage.from('media')
      .upload(`intrus-anon-${crypto.randomUUID()}.txt`, new Blob(['intrus']))
    expect(error).not.toBeNull()
  })
})
