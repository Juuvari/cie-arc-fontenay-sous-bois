// The shared helpers' createMemberClient() takes no arguments — it always
// creates a fresh member with a random email and signs in as them. This
// suite needs to sign in as specific pre-seeded fixtures (a pending member,
// two admins) instead, so — mirroring member-access.test.ts — it signs in
// locally with a small signInAs(email) wrapper rather than changing the
// shared helper's signature.
import { createClient } from '@supabase/supabase-js'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { serviceClient, deleteUser } from './helpers'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!

async function signInAs(email: string) {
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

// The brief's fixed fn-* emails otherwise collide on a second run without a
// db reset in between. Cleaning up here — unlike member-access.test.ts,
// which leaves its rls-* fixtures in place — lets this file be re-run on
// its own.
afterAll(async () => {
  await deleteUser(memberId)
  await deleteUser(adminId)
  await deleteUser(secondAdminId)
})

describe('a non-admin calling administrative functions', () => {
  it('cannot approve anyone', async () => {
    const client = await signInAs('fn-member@example.test')
    const { error } = await client.rpc('approve_member', { target: memberId })
    expect(error).not.toBeNull()
  })

  it('cannot suspend anyone', async () => {
    const client = await signInAs('fn-member@example.test')
    const { error } = await client.rpc('suspend_member', { target: adminId })
    expect(error).not.toBeNull()

    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('status').eq('id', adminId).single()
    expect(data?.status).toBe('approved')
  })

  it('cannot reinstate anyone', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'suspended' }).eq('id', memberId)

    const client = await signInAs('fn-member@example.test')
    const { error } = await client.rpc('reinstate_member', { target: memberId })
    expect(error).not.toBeNull()

    const { data } = await admin.from('profiles').select('status').eq('id', memberId).single()
    expect(data?.status).toBe('suspended')

    // Restore fixture state for the tests below that expect memberId pending.
    await admin.from('profiles').update({ status: 'pending' }).eq('id', memberId)
  })

  it('cannot set a role', async () => {
    const client = await signInAs('fn-member@example.test')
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
    const client = await signInAs('fn-admin@example.test')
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

  it('can suspend and then reinstate a member', async () => {
    const client = await signInAs('fn-admin@example.test')

    const { error: suspendError } = await client.rpc('suspend_member', { target: memberId })
    expect(suspendError).toBeNull()

    const admin = serviceClient()
    const { data: suspended } = await admin.from('profiles').select('status').eq('id', memberId).single()
    expect(suspended?.status).toBe('suspended')

    const { error: reinstateError } = await client.rpc('reinstate_member', { target: memberId })
    expect(reinstateError).toBeNull()

    const { data: reinstated } = await admin.from('profiles').select('status').eq('id', memberId).single()
    expect(reinstated?.status).toBe('approved')
  })

  it('rejects an unknown role', async () => {
    const client = await signInAs('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: 'superuser' })
    expect(error).not.toBeNull()
  })

  // `new_role not in (...)` and `new_role <> 'admin'` both evaluate to NULL
  // (not true) when new_role is NULL, so a naive implementation lets NULL
  // silently skip both the whitelist check and the last-admin guard and
  // reach the UPDATE — relying only on the column's NOT NULL constraint,
  // and leaking an English constraint-violation message into what is
  // supposed to be a French-only surface.
  it('rejects a null role with the French error, not a bare constraint violation', async () => {
    const client = await signInAs('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: memberId, new_role: null })
    expect(error).not.toBeNull()
    expect(error?.message).toContain('Rôle inconnu')

    const admin = serviceClient()
    const { data } = await admin.from('profiles').select('role').eq('id', memberId).single()
    expect(data?.role).toBe('member')
  })
})

describe('the last-admin guard', () => {
  it('refuses to suspend the last remaining admin', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'suspended' }).eq('id', secondAdminId)

    const client = await signInAs('fn-admin@example.test')
    const { error } = await client.rpc('suspend_member', { target: adminId })
    expect(error).not.toBeNull()

    const { data } = await admin.from('profiles').select('status').eq('id', adminId).single()
    expect(data?.status).toBe('approved')
  })

  it('refuses to demote the last remaining admin', async () => {
    const client = await signInAs('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: adminId, new_role: 'member' })
    expect(error).not.toBeNull()
  })

  it('allows demoting an admin while another approved admin remains', async () => {
    const admin = serviceClient()
    await admin.from('profiles').update({ status: 'approved' }).eq('id', secondAdminId)

    const client = await signInAs('fn-admin@example.test')
    const { error } = await client.rpc('set_member_role', { target: secondAdminId, new_role: 'member' })
    expect(error).toBeNull()
  })
})
