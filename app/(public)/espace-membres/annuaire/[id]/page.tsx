import { notFound } from 'next/navigation'
import { listDirectory } from '@/lib/directory'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'

/**
 * Reads the same function as the list rather than a second one: one gate,
 * one thing to test, and no way for the two to drift. An id that is not an
 * approved member simply is not in the result, so the page 404s instead of
 * reporting that someone is suspended.
 */
export default async function MemberPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const { entries, unavailable } = await listDirectory()

  if (unavailable) {
    return (
      <p role="alert" className="mx-auto max-w-2xl py-8 text-alerte">
        L&apos;annuaire est temporairement indisponible.
      </p>
    )
  }

  const member = entries.find((entry) => entry.id === id)
  if (!member) notFound()

  const roles = [bureauRoleLabel(member.bureauRole), titreLabel(member.titre)].filter(Boolean)

  return (
    <div className="mx-auto max-w-2xl py-8">
      <h1 className="mb-2 text-3xl">{member.displayName}</h1>

      {roles.length > 0 && (
        <p className="label-caps mb-8 text-foret">{roles.join(' · ')}</p>
      )}

      <dl className="flex flex-col gap-3 text-sm">
        {member.email && (
          <div>
            <dt className="label-caps text-foret">E-mail</dt>
            <dd>
              <a href={`mailto:${member.email}`} className="text-secondaire hover:text-sauge">
                {member.email}
              </a>
            </dd>
          </div>
        )}
        {member.phone && (
          <div>
            <dt className="label-caps text-foret">Téléphone</dt>
            <dd className="text-secondaire">{member.phone}</dd>
          </div>
        )}
        {!member.email && !member.phone && (
          <p className="text-secondaire">
            Ce membre n&apos;a pas partagé de coordonnées.
          </p>
        )}
      </dl>
    </div>
  )
}
