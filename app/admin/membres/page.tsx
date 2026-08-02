import { listMembers } from '@/lib/members'
import { PendingRequestCard } from '@/components/admin/PendingRequestCard'
import { MemberTable } from '@/components/admin/MemberTable'

export const metadata = { title: 'Membres' }

export default async function MembresPage() {
  const { pending, members, forbidden, unavailable } = await listMembers()

  if (forbidden) {
    return (
      <p className="text-secondaire">
        Cette section est réservée aux administrateurs de la compagnie.
      </p>
    )
  }

  if (unavailable) {
    return (
      <p className="text-secondaire">
        La liste des membres est temporairement indisponible.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-10">
      <div>
        <h1 className="mb-8 text-3xl">Membres</h1>
      </div>

      <section>
        <h2 className="mb-4 text-xl">Demandes en attente</h2>
        <PendingRequestCard requests={pending} />
      </section>

      <section>
        <h2 className="mb-4 text-xl">Membres de la compagnie</h2>
        <MemberTable members={members} />
      </section>
    </div>
  )
}
