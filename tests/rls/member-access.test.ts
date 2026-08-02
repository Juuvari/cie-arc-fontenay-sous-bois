// The shared helpers' createMemberClient() takes no arguments — it always
// creates a fresh member with a random email and signs in as them. This
// suite needs to sign in as specific pre-seeded fixtures (a pending member,
// an approved member, a suspended author) instead, so it signs in locally
// with anonClient() + signInWithPassword rather than changing the shared
// helper's signature.
import { createClient } from '@supabase/supabase-js'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { anonClient, serviceClient, deleteUser } from './helpers'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const testPassword = 'motdepasse-de-test-42'

async function signInAs(email: string) {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({ email, password: testPassword })
  if (error) throw error
  return client
}

let pendingId: string
let approvedId: string
let suspendedAuthorId: string

beforeAll(async () => {
  const admin = serviceClient()
  const mk = async (email: string, status: string, role: string) => {
    const { data, error } = await admin.auth.admin.createUser({
      email,
      password: testPassword,
      email_confirm: true,
    })
    if (error || !data.user) throw error ?? new Error('échec de création')
    await admin.from('profiles').update({ status, role }).eq('id', data.user.id)
    return data.user.id
  }
  pendingId = await mk('rls-pending@example.test', 'pending', 'member')
  approvedId = await mk('rls-approved@example.test', 'approved', 'member')
  suspendedAuthorId = await mk('rls-susp@example.test', 'suspended', 'author')
})

afterAll(async () => {
  await deleteUser(pendingId)
  await deleteUser(approvedId)
  await deleteUser(suspendedAuthorId)
})

describe('anonymous column access to profiles', () => {
  it('can read display_name, so article bylines still work', async () => {
    const { data, error } = await anonClient().from('profiles').select('display_name')
    expect(error).toBeNull()
    expect(Array.isArray(data)).toBe(true)
  })

  // Asserting the specific '42501' (insufficient_privilege) code, not just
  // that *an* error occurred: a misspelled or renamed column returns '42703'
  // (column does not exist) and would pass this test identically, silently
  // stopping it from catching a dropped or renamed role/status column.
  it('cannot read role', async () => {
    const { error } = await anonClient().from('profiles').select('role')
    expect(error?.code).toBe('42501')
  })

  it('cannot read status', async () => {
    const { error } = await anonClient().from('profiles').select('status')
    expect(error?.code).toBe('42501')
  })

  it('cannot read signup_message', async () => {
    const { error } = await anonClient().from('profiles').select('signup_message')
    expect(error?.code).toBe('42501')
  })
})

describe('a suspended author', () => {
  it('cannot insert a post', async () => {
    const client = await signInAs('rls-susp@example.test')
    const { error } = await client.from('posts').insert({ slug: 'intrus', title: 'Intrus' })
    expect(error).not.toBeNull()
  })

  it('cannot insert a gallery album', async () => {
    const client = await signInAs('rls-susp@example.test')
    const { error } = await client.from('gallery_albums').insert({ slug: 'x', title: 'X' })
    expect(error).not.toBeNull()
  })

  // The migration's comment names posts, gallery and storage as the three
  // surfaces suspension must close (is_publisher() gates all three storage
  // policies too) — this backs that claim for the third surface.
  it('cannot upload to the media bucket', async () => {
    const client = await signInAs('rls-susp@example.test')
    const { error } = await client.storage
      .from('media')
      .upload(`intrus-susp-${crypto.randomUUID()}.txt`, new Blob(['intrus']))
    expect(error).not.toBeNull()
  })
})

describe('a pending member', () => {
  it('cannot read another member row', async () => {
    const client = await signInAs('rls-pending@example.test')
    const { data } = await client.from('profiles').select('id').eq('id', approvedId)
    expect(data ?? []).toEqual([])
  })

  it('cannot approve itself', async () => {
    const client = await signInAs('rls-pending@example.test')
    await client.from('profiles').update({ status: 'approved' }).eq('id', pendingId)
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('status').eq('id', pendingId).single()
    expect(data?.status).toBe('pending')
  })

  it('cannot promote itself', async () => {
    const client = await signInAs('rls-pending@example.test')
    await client.from('profiles').update({ role: 'admin' }).eq('id', pendingId)
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('role').eq('id', pendingId).single()
    expect(data?.role).toBe('member')
  })
})

describe('an approved member', () => {
  it('can read its own row', async () => {
    const client = await signInAs('rls-approved@example.test')
    const { data } = await client.from('profiles').select('id, status').eq('id', approvedId)
    expect(data).toHaveLength(1)
  })
})

describe('signup_notification_log', () => {
  it('is unreachable by anonymous callers', async () => {
    const { error } = await anonClient().from('signup_notification_log').select('bucket')
    expect(error).not.toBeNull()
  })
})
