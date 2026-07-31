import Link from 'next/link'
import { signOut } from '@/app/admin/actions'

export function AdminNav({ displayName }: { displayName: string }) {
  return (
    <header className="border-b border-foret/15 bg-parchemin-2">
      <div className="mx-auto flex max-w-5xl items-center gap-6 px-6 py-3">
        <span className="label-caps mr-auto text-foret">Administration</span>
        <Link href="/admin/articles" className="label-caps text-foret">Articles</Link>
        <Link href="/admin/galerie" className="label-caps text-foret">Galerie</Link>
        <Link href="/admin/compte" className="label-caps text-foret">{displayName}</Link>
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
