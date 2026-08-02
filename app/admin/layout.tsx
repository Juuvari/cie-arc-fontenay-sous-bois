import type { ReactNode } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import { AdminNav } from '@/components/admin/AdminNav'
import { signOut } from '@/app/(public)/connexion/actions'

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

  // 'member' is the default role for every account (see 0001_initial_schema.sql)
  // and is not a publisher; a suspended author isn't one either (status added
  // in 0004_member_accounts.sql). Middleware only checks for a session, so a
  // signed-in non-publisher would otherwise reach the full admin shell and
  // find every action silently refused by RLS. Checked here, in the layout
  // that wraps every /admin/* page: Next.js always renders a segment's layout
  // for a matched page request, so this cannot be bypassed by navigating
  // directly to e.g. /admin/articles. It does not protect server actions
  // invoked independently of a page render, but those are unaffected here —
  // the actual write path (Task 8's post mutations) is enforced by
  // is_publisher() at the RLS layer regardless of what the UI shows.
  //
  // Delegated to the database via RPC rather than re-deriving the rule from
  // role/status here: is_publisher() is the single definition of "publisher"
  // and this must never be able to drift from it again.
  const { data: isPublisher } = await supabase.rpc('is_publisher')

  if (!isPublisher) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <h1 className="mb-4 text-3xl">Accès réservé</h1>
        <p className="mb-8 text-secondaire">
          Votre compte ne dispose pas des droits de publication. Contactez un
          administrateur de la compagnie si vous pensez qu&apos;il s&apos;agit
          d&apos;une erreur.
        </p>
        <form action={signOut}>
          <button
            type="submit"
            className="label-caps rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin"
          >
            Déconnexion
          </button>
        </form>
      </div>
    )
  }

  return (
    <>
      <AdminNav displayName={profile?.display_name ?? 'Compte'} />
      <main className="mx-auto max-w-5xl px-6 py-10">{children}</main>
    </>
  )
}
