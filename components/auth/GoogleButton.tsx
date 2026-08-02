'use client'

import { createBrowserClient } from '@/lib/supabase/client'

export function GoogleButton({ label }: { label: string }) {
  async function signInWithGoogle() {
    const supabase = createBrowserClient()
    await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/auth/callback` },
    })
  }

  return (
    <button
      type="button"
      onClick={signInWithGoogle}
      className="label-caps w-full rounded-sm border border-foret/25 px-6 py-3 font-semibold text-foret hover:border-laiton"
    >
      {label}
    </button>
  )
}
