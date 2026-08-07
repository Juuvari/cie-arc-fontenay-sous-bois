import { createServerClient } from '@/lib/supabase/server'
import { EventEditor } from '@/components/admin/EventEditor'

export const metadata = { title: 'Nouvel événement' }

export default async function NewEventPage() {
  const supabase = await createServerClient()
  const { data: categories, error } = await supabase
    .from('event_categories')
    .select('slug, label')
    .order('sort_order')

  // A failed read here used to fall back to an empty array, which renders
  // an empty <select> — the form can then only fail downstream with "La
  // catégorie est obligatoire.", which points a publisher at the wrong
  // field for what is actually a database outage.
  if (error) {
    console.error('admin/agenda/nouveau: event_categories query failed', error)
    throw new Error('Impossible de charger les catégories.')
  }

  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvel événement</h1>
      <EventEditor categories={categories ?? []} />
    </>
  )
}
