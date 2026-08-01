// The shared helpers' createMemberClient() takes no arguments — it always
// creates a fresh member with a random email and signs in as them. This
// suite needs to sign in as specific pre-seeded fixtures (a pending member,
// two admins) instead, so — mirroring member-access.test.ts — it signs in
// locally with a small createMemberClient(email) wrapper rather than
// changing the shared helper's signature.
import { createClient } from '@supabase/supabase-js'
import { describe, it, expect, beforeAll } from 'vitest'
import { serviceClient } from './helpers'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

async function createMemberClient(email: string) {
  const client = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error } = await client.auth.signInWithPassword({
    email,
    password: 'motdepasse-de-test-42',
  })
  if (error) throw error
  return client
}

let memberId: string
let adminId: string
let secondAdminId: string

async function mk(admin: ReturnType<typeof serviceClient>, email: string, status: string, role: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: 'motdepasse-de-test-42',
    email_confirm: true,
  })
  if (error) throw error
  await admin.from('profiles').update({ status, role }).eq('id', data.user.id)
  return data.user.id
}

beforeAll(async () => {
  const admin = serviceClient()
  memberId = await mk(admin, 'fn-member@example.test', 'pending', 'member')
  adminId = await mk(admin, 'fn-admin@example.test', 'approved', 'admin')
  secondAdminId = await mk(admin, 'fn-admin2@example.test', 'approved', 'admin')
})

describe('a non-admin calling administrative functions', () => {
  it('cannot approve anyone', async () => {
    const client = await createMemberClient('fn-member@example.test')
    const { error } = await client.rpc('approve_member', { target: memberId })
    expect(error).not.toBeNull()
  })

  it('cannot set a role', async () => {
    const client = await createMemberClient('fn-member@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: 'admin' })
    expect(error).not.toBeNull()
  })

  it('leaves the target untouched after a refused call', async () => {
    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('status, role').eq('id', memberId).single()
    expect(data?.status).toBe('pending')
    expect(data?.role).toBe('member')
  })
})

describe('an admin', () => {
  it('can approve a pending member and the approval is recorded', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('approve_member', { target: memberId })
    expect(error).toBeNull()

    const admin = serviceClient()
    const { data } = await admin
      .from('profiles')
      .select('status, approved_at, approved_by, signup_message')
      .eq('id', memberId)
      .single()
    expect(data?.status).toBe('approved')
    expect(data?.approved_at).not.toBeNull()
    expect(data?.approved_by).toBe(adminId)
    expect(data?.signup_message).toBeNull()
  })

  it('rejects an unknown role', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: 'superuser' })
    expect(error).not.toBeNull()
  })
})

describe('the last-admin guard', () => {
  it('refuses to suspend the last remaining admin', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'suspended' }).eq('id', secondAdminId)

    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('suspend_member', { target: adminId })
    expect(error).not.toBeNull()

    const { data } = await admin.from('profiles').select('status').eq('id', adminId).single()
    expect(data?.status).toBe('approved')
  })

  it('refuses to demote the last remaining admin', async () => {
    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: adminId, new_role: 'member' })
    expect(error).not.toBeNull()
  })

  it('allows demoting an admin while another approved admin remains', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'approved' }).eq('id', secondAdminId)

    const client = await createMemberClient('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: secondAdminId, new_role: 'member' })
    expect(error).toBeNull()
  })
})
