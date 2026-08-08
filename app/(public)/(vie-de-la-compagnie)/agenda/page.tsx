import { Agenda } from '@/components/agenda/Agenda'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { monthBounds, parseMonth, parseOpen, parseView } from '@/lib/agenda-params'
import { listAgenda } from '@/lib/events'

export const metadata = {
  title: 'Agenda',
  description: "Les concours, entraînements et rendez-vous de la Compagnie d'Arc de Fontenay-sous-Bois.",
}

export default async function AgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[]; mois?: string | string[]; ouvert?: string | string[] }>
}) {
  const params = await searchParams
  const view = parseView(params.vue)
  const { year, month } = parseMonth(params.mois, new Date())
  const { from, to } = monthBounds(year, month)
  const open = parseOpen(params.ouvert)

  // 'public' rather than the caller's own permissions: this route's audience
  // is fixed by its path, so a signed-in member sees here exactly what a
  // visitor sees. Narrowing only — RLS is still the ceiling.
  const { entries, unavailable } = await listAgenda(from, to, 'public')

  return (
    <section className="mb-20">
      <SectionHeading kicker="Vie de la compagnie" title="Agenda" level={1} />
      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : (
        <Agenda
          entries={entries}
          view={view}
          year={year}
          month={month}
          basePath="/agenda"
          open={open}
        />
      )}
    </section>
  )
}
