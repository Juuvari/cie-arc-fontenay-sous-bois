import Link from 'next/link'
import { listDirectory } from '@/lib/directory'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'

export default async function DirectoryPage() {
  const { entries, unavailable } = await listDirectory()

  if (unavailable) {
    return (
      <div className="mx-auto max-w-2xl py-8">
        <h1 className="mb-8 text-3xl">Annuaire</h1>
        <p role="alert" className="text-alerte">
          L&apos;annuaire est temporairement indisponible.
        </p>
      </div>
    )
  }

  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-8 text-3xl">Annuaire</h1>

      <ul className="divide-y divide-foret/10">
        {entries.map((entry) => {
          const roles = [bureauRoleLabel(entry.bureauRole), titreLabel(entry.titre)]
            .filter(Boolean)
            .join(' · ')

          return (
            <li key={entry.id}>
              <Link
                href={`/espace-membres/annuaire/${entry.id}`}
                className="block py-3 hover:text-sauge"
              >
                <span className="font-serif text-lg text-foret">{entry.displayName}</span>
                {roles && <span className="ml-3 text-sm text-secondaire">{roles}</span>}
              </Link>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
