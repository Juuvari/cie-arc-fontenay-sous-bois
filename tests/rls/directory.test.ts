import { describe, expect, it } from 'vitest'
import { anonClient, createMemberClient, deleteUser, serviceClient } from './helpers'

async function approvedMember() {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

describe('list_directory', () => {
  // Both of the next two tests seed a genuine approved member first, and
  // that bystander is the entire point. Without one, the table holds only
  // the unauthorised caller, so list_directory's `p.status = 'approved'`
  // filter returns [] on its own — and the test passes just as happily
  // with is_approved_member() stripped from the WHERE. It would assert
  // "nothing exists to return", not "the gate refused me". The step 6
  // negative control caught exactly that, which is what it is for.
  it('returns nothing to a pending member even when the directory is not empty', async () => {
    const bystander = await approvedMember()
    // createMemberClient leaves status at its 'pending' default.
    const { client, userId } = await createMemberClient()
    try {
      const { data, error } = await client.rpc('list_directory')
      expect(error).toBeNull()
      expect(data).toEqual([])
    } finally {
      await deleteUser(userId)
      await deleteUser(bystander.userId)
    }
  })

  it('returns nothing to a suspended member even when the directory is not empty', async () => {
    const bystander = await approvedMember()
    const { client, userId } = await approvedMember()
    await serviceClient().from('profiles').update({ status: 'suspended' }).eq('id', userId)
    try {
      const { data } = await client.rpc('list_directory')
      expect(data).toEqual([])
    } finally {
      await deleteUser(userId)
      await deleteUser(bystander.userId)
    }
  })

  it('cannot be executed by an anonymous caller', async () => {
    const { error } = await anonClient().rpc('list_directory')
    expect(error).not.toBeNull()
  })

  it('nulls a hidden phone for other members and keeps a shared email', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({
        display_name: 'Sujet Annuaire',
        phone: '0000000000',
        phone_public: false,
        email_public: true,
      })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)

      expect(row).toBeTruthy()
      // The assertion that matters: absent from the payload, not merely
      // absent from a rendered page.
      expect(row.phone).toBeNull()
      expect(row.email).toContain('@example.test')
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  // The two tests below cover the other half of the projection. Without
  // them, replacing `case when p.email_public then u.email::text end` with
  // a bare `u.email::text` — publishing the address of every member who
  // opted out — leaves the whole suite green, and so does replacing the
  // phone CASE with `null::text`. Both mutations were demonstrated against
  // the first version of this file.
  it('nulls a hidden email for other members', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({ email_public: false })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)
      expect(row).toBeTruthy()
      expect(row.email).toBeNull()
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  it('returns a shared phone to other members', async () => {
    const reader = await approvedMember()
    const subject = await approvedMember()
    await serviceClient()
      .from('profiles')
      .update({ phone: '0102030405', phone_public: true })
      .eq('id', subject.userId)

    try {
      const { data } = await reader.client.rpc('list_directory')
      const row = data?.find((r: { id: string }) => r.id === subject.userId)
      expect(row.phone).toBe('0102030405')
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(subject.userId)
    }
  })

  it('omits members who are not approved', async () => {
    const reader = await approvedMember()
    const { userId: pendingId } = await createMemberClient()
    try {
      const { data } = await reader.client.rpc('list_directory')
      expect(data?.some((r: { id: string }) => r.id === pendingId)).toBe(false)
    } finally {
      await deleteUser(reader.userId)
      await deleteUser(pendingId)
    }
  })
})

describe('profile writes', () => {
  it('lets a member set their own phone and visibility', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client
        .from('profiles')
        .update({ phone: '0102030405', phone_public: true })
        .eq('id', userId)
      expect(error).toBeNull()
    } finally {
      await deleteUser(userId)
    }
  })

  it('does not let a member set their own titles, status or role', async () => {
    const { client, userId } = await approvedMember()
    try {
      for (const payload of [
        { bureau_role: 'capitaine' },
        { titre: 'roy' },
        { status: 'approved' },
        { role: 'admin' },
      ]) {
        const { error } = await client.from('profiles').update(payload).eq('id', userId)
        expect(error, `expected ${JSON.stringify(payload)} to be refused`).not.toBeNull()
      }
    } finally {
      await deleteUser(userId)
    }
  })
})

describe('set_member_titles', () => {
  it('refuses a caller who is not an admin', async () => {
    const { client, userId } = await approvedMember()
    try {
      const { error } = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: 'capitaine',
        new_titre: null,
      })
      expect(error?.message).toContain('administrateurs')
    } finally {
      await deleteUser(userId)
    }
  })

  it('accepts NULL to clear a title and rejects an unknown value', async () => {
    const { client, userId } = await approvedMember()

    // Promote them with the service role, then call the function as
    // themselves. The service role cannot make this call: it holds no
    // execute grant (0008 grants it to `authenticated` only, following
    // 0005), and its JWT carries no `sub`, so auth.uid() is null and
    // is_admin() is false. The session established before the promotion is
    // still the right caller — is_admin() reads the profiles row at call
    // time, not a claim baked into the token.
    await serviceClient().from('profiles').update({ role: 'admin' }).eq('id', userId)

    try {
      const cleared = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: null,
        new_titre: null,
      })
      expect(cleared.error).toBeNull()

      const rejected = await client.rpc('set_member_titles', {
        target: userId,
        new_bureau_role: 'grand-manitou',
        new_titre: null,
      })
      expect(rejected.error?.message).toContain('Fonction inconnue')
    } finally {
      await deleteUser(userId)
    }
  })
})
