import { createServerClient } from '@/lib/supabase/server'
import { EventEditor } from '@/components/admin/EventEditor'

export const metadata = { title: 'Nouvel événement' }

export default async function NewEventPage() {
  const supabase = await createServerClient()
  const { data: categories } = await supabase
    .from('event_categories')
    .select('slug, label')
    .order('sort_order')

  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvel événement</h1>
      <EventEditor categories={categories ?? []} />
    </>
  )
}
