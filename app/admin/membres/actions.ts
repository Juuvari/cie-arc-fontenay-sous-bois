'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/supabase/server'

// The database raises French messages for refusals (not an admin, last
// admin, unknown role, member not found), each with one of these three
// SQLSTATEs (see supabase/migrations/0005_member_admin_functions.sql).
// Surface those verbatim — they are written for the reader. Anything else
// (a malformed uuid, a constraint we didn't anticipate, a connection error)
// is a raw provider message that does not belong in front of a club
// volunteer, so it collapses to one generic sentence instead. This is a
// floor on what reaches the page, not a second copy of the database's
// rules — the rules themselves stay in SQL.
const KNOWN_REFUSAL_SQLSTATES = new Set([
  '42501', // insufficient_privilege — assert_admin()
  'P0002', // no_data_found — assert_member_exists()
  '23514', // check_violation — assert_not_last_admin() / unknown role
])
const GENERIC_FAILURE = "L'action a échoué. Réessayez ou contactez un autre administrateur."

function messageFor(error: { code?: string | null; message: string }): string {
  if (KNOWN_REFUSAL_SQLSTATES.has(error.code ?? '')) return error.message
  return GENERIC_FAILURE
}

async function call(
  fn: 'approve_member' | 'suspend_member' | 'reinstate_member',
  args: { target: string },
): Promise<{ error: string } | void>
async function call(
  fn: 'set_member_role',
  args: { target: string; new_role: string },
): Promise<{ error: string } | void>
async function call(
  fn: 'set_member_titles',
  args: { target: string; new_bureau_role: string | null; new_titre: string | null },
): Promise<{ error: string } | void>
async function call(
  fn: 'approve_member' | 'suspend_member' | 'reinstate_member' | 'set_member_role' | 'set_member_titles',
  args: {
    target: string
    new_role?: string
    new_bureau_role?: string | null
    new_titre?: string | null
  },
) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc(fn, args)

  if (error) {
    return { error: messageFor(error) }
  }

  revalidatePath('/admin/membres')
  revalidatePath('/admin', 'layout')
}

export async function approve(id: string) {
  return call('approve_member', { target: id })
}

export async function suspend(id: string) {
  return call('suspend_member', { target: id })
}

export async function reinstate(id: string) {
  return call('reinstate_member', { target: id })
}

export async function setRole(id: string, role: string) {
  return call('set_member_role', { target: id, new_role: role })
}

export async function setTitles(id: string, bureauRole: string | null, titre: string | null) {
  return call('set_member_titles', {
    target: id,
    new_bureau_role: bureauRole,
    new_titre: titre,
  })
}

export async function deleteMember(id: string) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée.' }

  // Authorisation and the last-admin guard both live in the database.
  // Calling suspend_member first is not a workaround — it is how this
  // action inherits both checks before it ever reaches the privileged
  // client below.
  const guard = await supabase.rpc('suspend_member', { target: id })
  if (guard.error) return { error: messageFor(guard.error) }

  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )

  const { error } = await admin.auth.admin.deleteUser(id)
  if (error) {
    // The guard above already succeeded, so the person is suspended, not
    // untouched. Saying only "the deletion failed" hides that an admin
    // who thinks a refusal left a pending applicant alone will not look
    // again — they are in fact suspended.
    return {
      error: 'La suppression a échoué. Le compte a été suspendu mais n\'a pas été supprimé.',
    }
  }

  revalidatePath('/admin/membres')
  revalidatePath('/admin', 'layout')
}
