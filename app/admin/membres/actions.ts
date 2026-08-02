'use server'

import { revalidatePath } from 'next/cache'
import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/supabase/server'

async function call(
  fn: 'approve_member' | 'suspend_member' | 'reinstate_member',
  args: { target: string },
): Promise<{ error: string } | void>
async function call(
  fn: 'set_member_role',
  args: { target: string; new_role: string },
): Promise<{ error: string } | void>
async function call(
  fn: 'approve_member' | 'suspend_member' | 'reinstate_member' | 'set_member_role',
  args: { target: string; new_role?: string },
) {
  const supabase = await createServerClient()
  const { error } = await supabase.rpc(fn, args)

  if (error) {
    // The database raises French messages for refusals (not an admin, last
    // admin, unknown role, member not found). Surface them; they are
    // written for the reader — do not replace them with generic text or a
    // parallel TypeScript copy of the same rules.
    return { error: error.message }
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

export async function deleteMember(id: string) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée.' }

  // Authorisation and the last-admin guard both live in the database.
  // Calling suspend_member first is not a workaround — it is how this
  // action inherits both checks before it ever reaches the privileged
  // client below.
  const guard = await supabase.rpc('suspend_member', { target: id })
  if (guard.error) return { error: guard.error.message }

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
