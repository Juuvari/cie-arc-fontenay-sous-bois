import { Agenda } from '@/components/agenda/Agenda'
import { monthBounds, parseMonth, parseOpen, parseView } from '@/lib/agenda-params'
import { listAgenda } from '@/lib/events'

export const metadata = { title: 'Agenda', robots: { index: false } }

export default async function MembersAgendaPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string | string[]; mois?: string | string[]; ouvert?: string | string[] }>
}) {
  const params = await searchParams
  const view = parseView(params.vue)
  const { year, month } = parseMonth(params.mois, new Date())
  const { from, to } = monthBounds(year, month)
  const open = parseOpen(params.ouvert)

  // The surrounding layout is NOT the data barrier — Next renders a page in
  // parallel with its layout, so its early return hides pixels, not data.
  // What keeps a stranger's response body empty here is RLS: an
  // unauthenticated or unapproved caller simply receives no 'membres' rows.
  const { entries, unavailable } = await listAgenda(from, to, 'membre')

  return (
    <div className="mx-auto max-w-3xl py-8">
      <h1 className="mb-8 text-3xl">Agenda</h1>
      {unavailable ? (
        <p className="text-secondaire">L&apos;agenda est momentanément indisponible.</p>
      ) : (
        <Agenda
          entries={entries}
          view={view}
          year={year}
          month={month}
          basePath="/espace-membres/agenda"
          open={open}
        />
      )}
    </div>
  )
}
