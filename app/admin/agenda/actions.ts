'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { suggestEventSlug, toParisInstant } from '@/lib/admin/events'
import type { Json } from '@/lib/supabase/types'

const VISIBILITIES = ['brouillon', 'membres', 'public'] as const

/**
 * No is_publisher() check here, deliberately. The write policy on `events`
 * is the gate, and re-checking in application code would create a second
 * definition that can drift from the first. A non-publisher's write simply
 * affects no rows.
 */
export async function saveEvent(formData: FormData) {
  const supabase = await createServerClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const id = formData.get('id') ? String(formData.get('id')) : null
  const title = String(formData.get('title') ?? '').trim()
  const excerpt = String(formData.get('excerpt') ?? '').trim()
  const place = String(formData.get('place') ?? '').trim()
  const categorySlug = String(formData.get('categorySlug') ?? '')
  const startsDate = String(formData.get('startsDate') ?? '')
  const startsTime = String(formData.get('startsTime') ?? '')
  const endsDate = String(formData.get('endsDate') ?? '')
  const endsTime = String(formData.get('endsTime') ?? '')
  const allDay = formData.get('allDay') === 'on'

  const rawVisibility = String(formData.get('visibility') ?? '')
  const visibility = (VISIBILITIES as readonly string[]).includes(rawVisibility)
    ? rawVisibility
    : 'brouillon'

  if (!title) return { error: 'Le titre est obligatoire.' }
  if (!startsDate) return { error: 'La date est obligatoire.' }
  if (!categorySlug) return { error: 'La catégorie est obligatoire.' }

  let content: unknown
  try {
    content = JSON.parse(String(formData.get('content') ?? '{}'))
  } catch {
    return { error: "Le contenu de l'éditeur est illisible." }
  }

  const startsAt = toParisInstant(startsDate, allDay ? '' : startsTime)
  const endsAt = endsDate ? toParisInstant(endsDate, allDay ? '' : endsTime) : null

  if (endsAt && endsAt < startsAt) {
    return { error: 'La fin ne peut pas précéder le début.' }
  }

  const row = {
    title,
    excerpt,
    place,
    category_slug: categorySlug,
    visibility,
    starts_at: startsAt.toISOString(),
    ends_at: endsAt?.toISOString() ?? null,
    all_day: allDay,
    content: content as Json,
  }

  if (id) {
    const { error } = await supabase.from('events').update(row).eq('id', id)
    if (error) return { error: "L'enregistrement a échoué." }
  } else {
    const { data: existing } = await supabase.from('events').select('slug')
    const slug = suggestEventSlug(title, startsAt, (existing ?? []).map((e) => e.slug))

    const { error } = await supabase
      .from('events')
      .insert({ ...row, slug, author_id: user.id })
    if (error) {
      // The unique constraint is the real guarantee behind the suggestion.
      return error.code === '23505'
        ? { error: 'Un événement porte déjà cette adresse. Modifiez le titre.' }
        : { error: "L'enregistrement a échoué." }
    }
  }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}

export async function deleteEvent(formData: FormData) {
  const supabase = await createServerClient()
  const id = String(formData.get('id') ?? '')
  if (!id) return { error: 'Événement introuvable.' }

  const { error } = await supabase.from('events').delete().eq('id', id)
  if (error) return { error: 'La suppression a échoué.' }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}
