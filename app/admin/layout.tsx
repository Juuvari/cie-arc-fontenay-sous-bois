import type { ReactNode } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { AdminNav } from '@/components/admin/AdminNav'

export const metadata = { title: 'Administration', robots: { index: false } }

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // The login page renders through this layout too, before a user exists.
  if (!user) return <>{children}</>

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name')
    .eq('id', user.id)
    .maybeSingle()

  return (
    <>
      <AdminNav displayName={profile?.display_name ?? 'Compte'} />
      <div className="mx-auto max-w-5xl px-6 py-10">{children}</div>
    </>
  )
}
