import { createServerClient } from '@/lib/supabase/server'
import { SeriesEditor } from '@/components/admin/SeriesEditor'

export const metadata = { title: 'Nouvelle série récurrente' }

export default async function NewSeriesPage() {
  const supabase = await createServerClient()
  const { data: categories, error } = await supabase
    .from('event_categories')
    .select('slug, label')
    .order('sort_order')

  // Same reasoning as app/admin/agenda/nouveau/page.tsx: an empty <select>
  // from a swallowed error would surface downstream as "La catégorie est
  // obligatoire.", misdirecting a publisher away from the real outage.
  if (error) {
    console.error('admin/agenda/series/nouveau: event_categories query failed', error)
    throw new Error('Impossible de charger les catégories.')
  }

  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvelle série récurrente</h1>
      <SeriesEditor categories={categories ?? []} />
    </>
  )
}
