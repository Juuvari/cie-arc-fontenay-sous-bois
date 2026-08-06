import { createServerClient } from '@/lib/supabase/server'
import { SeriesEditor } from '@/components/admin/SeriesEditor'

export const metadata = { title: 'Nouvelle série récurrente' }

export default async function NewSeriesPage() {
  const supabase = await createServerClient()
  const { data: categories } = await supabase
    .from('event_categories')
    .select('slug, label')
    .order('sort_order')

  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvelle série récurrente</h1>
      <SeriesEditor categories={categories ?? []} />
    </>
  )
}
