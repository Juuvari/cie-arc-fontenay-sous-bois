'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

/**
 * No is_approved_member() check in either action, deliberately. The insert
 * policy on session_signups carries `profile_id = auth.uid() and
 * is_approved_member()`, and the delete policy carries
 * `profile_id = auth.uid()`. Re-checking here would create a second
 * definition of the rule that can drift from the policy — the same reasoning
 * as app/admin/agenda/actions.ts.
 *
 * The member's identity comes from the session, never from the form. A
 * hidden profile field would be a value the caller controls, and the policy
 * would then be enforcing the attacker's own claim.
 */
export async function joinSession(formData: FormData) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  const { error } = await supabase
    .from('session_signups')
    .insert({ session_id: sessionId, profile_id: user.id })

  // 23505 is the composite primary key refusing a second signup. Someone
  // double-clicking is not an error worth showing them; they are on the
  // list, which is what they asked for.
  if (error && error.code !== '23505') {
    console.error('joinSession failed:', error)
    return { error: 'Inscription impossible.' }
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { error: null }
}

export async function leaveSession(formData: FormData) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const sessionId = String(formData.get('sessionId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  // The profile_id filter is not the security boundary — the delete policy
  // is. It is here so the statement expresses what it means to do.
  const { error } = await supabase
    .from('session_signups')
    .delete()
    .eq('session_id', sessionId)
    .eq('profile_id', user.id)

  if (error) {
    console.error('leaveSession failed:', error)
    return { error: 'Désinscription impossible.' }
  }

  if (slug) revalidatePath(`/agenda/${slug}`)
  return { error: null }
}
