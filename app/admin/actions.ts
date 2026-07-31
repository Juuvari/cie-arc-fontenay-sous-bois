'use server'

import { redirect } from 'next/navigation'
import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'

export async function signIn(formData: FormData) {
  const supabase = await createServerClient()

  const { error } = await supabase.auth.signInWithPassword({
    email: String(formData.get('email') ?? ''),
    password: String(formData.get('password') ?? ''),
  })

  // Deliberately vague: revealing whether the address exists would let
  // someone enumerate the club's publisher accounts.
  if (error) return { error: 'Identifiants incorrects.' }

  revalidatePath('/admin', 'layout')
  redirect('/admin/articles')
}

export async function signOut() {
  const supabase = await createServerClient()
  await supabase.auth.signOut()
  revalidatePath('/admin', 'layout')
  redirect('/admin/login')
}
