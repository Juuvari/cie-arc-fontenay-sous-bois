'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

export async function updateProfile(
  formData: FormData,
): Promise<{ error: string } | { saved: true }> {
  const supabase = await createServerClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const displayName = String(formData.get('displayName') ?? '').trim()
  if (!displayName) return { error: 'Le nom est obligatoire.' }

  const phoneRaw = String(formData.get('phone') ?? '').trim()

  // The column list is a hardcoded literal: no client input can influence
  // which columns are written. The row policy from 0004 confines the
  // update to the caller's own row, and status, role, bureau_role and
  // titre are not granted to `authenticated` at all.
  const { error } = await supabase
    .from('profiles')
    .update({
      display_name: displayName,
      phone: phoneRaw === '' ? null : phoneRaw,
      phone_public: formData.get('phonePublic') === 'on',
      email_public: formData.get('emailPublic') === 'on',
    })
    .eq('id', user.id)

  if (error) {
    console.error('updateProfile failed:', error)
    return { error: "L'enregistrement a échoué. Réessayez." }
  }

  revalidatePath('/espace-membres/profil')
  revalidatePath('/espace-membres/annuaire')
  return { saved: true as const }
}
