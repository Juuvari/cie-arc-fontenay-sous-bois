import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'

export const metadata = { title: 'Espace membres', robots: { index: false } }

/**
 * Turns a stranger away with something readable instead of a broken page.
 *
 * This is NOT the data barrier, and nothing below it may rely on it as
 * one. Next renders a page in parallel with its layout, so an early return
 * here hides pixels, not data — cycle 1 proved exactly that, with a
 * sabotaged build in which a pending member's response body carried every
 * member's email while the screen showed only a refusal. The real gate is
 * inside list_directory().
 */
export default async function MembersLayout({ children }: { children: ReactNode }) {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) redirect('/connexion')

  // Delegated to the database rather than re-derived from status here:
  // is_approved_member() is the single definition, and this must not drift
  // from it. An RPC error yields no data, which denies — fails closed.
  const { data: isMember } = await supabase.rpc('is_approved_member')

  if (!isMember) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <h1 className="mb-4 text-3xl">Accès réservé</h1>
        <p className="text-secondaire">
          Cet espace est réservé aux membres de la compagnie dont le compte a
          été validé.
        </p>
      </div>
    )
  }

  return <>{children}</>
}
