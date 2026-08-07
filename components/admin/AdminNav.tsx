import Link from 'next/link'
import { signOut } from '@/app/(public)/connexion/actions'
import { createServerClient } from '@/lib/supabase/server'
import { countPending } from '@/lib/members'

export async function AdminNav({ displayName }: { displayName: string }) {
  // Kept in this component rather than threaded through app/admin/layout.tsx
  // as props: the nav is the only place that needs to know whether to show
  // the Membres link at all, and computing it here means layout.tsx (which
  // only gates on is_publisher()) never has to widen its own contract to
  // pass admin-only data down. An author must not be shown a door that
  // refuses them, so the link itself — not just the page behind it — is
  // conditional on is_admin().
  const supabase = await createServerClient()
  const { data: isAdmin } = await supabase.rpc('is_admin')
  const pendingCount = isAdmin ? await countPending() : 0

  return (
    <header className="border-b border-foret/15 bg-parchemin-2">
      <div className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
        <span className="label-caps mr-auto text-foret">Administration</span>
        <Link href="/admin/articles" className="label-caps text-foret">Articles</Link>
        <Link href="/admin/galerie" className="label-caps text-foret">Galerie</Link>
        <Link href="/admin/agenda" className="label-caps text-foret">Agenda</Link>
        {isAdmin && (
          <Link href="/admin/membres" className="label-caps text-foret">
            {pendingCount > 0 ? `Membres (${pendingCount})` : 'Membres'}
          </Link>
        )}
        <span className="label-caps text-foret">{displayName}</span>
        <Link href="/" className="label-caps text-secondaire">Voir le site</Link>
        <form action={signOut}>
          <button type="submit" className="label-caps text-secondaire hover:text-foret">
            Déconnexion
          </button>
        </form>
      </div>
    </header>
  )
}
