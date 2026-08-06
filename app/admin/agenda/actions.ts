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
  // A blank start time must not silently become midnight: toParisInstant
  // treats '' as 00:00 (by design, for all-day events), so a timed event
  // needs this rejected explicitly rather than trusting the input's
  // `required` attribute, which a replayed request bypasses entirely.
  if (!allDay && !startsTime) return { error: "L'heure de début est obligatoire." }
  if (!categorySlug) return { error: 'La catégorie est obligatoire.' }

  let content: unknown
  try {
    content = JSON.parse(String(formData.get('content') ?? '{}'))
  } catch {
    return { error: "Le contenu de l'éditeur est illisible." }
  }

  const startsAt = toParisInstant(startsDate, allDay ? '' : startsTime)
  // A blank end time on a same/other-day end date defaults to the end of
  // that day, not midnight: leaving "Fin" filled but its time empty is not
  // the admin asking for the event to end before it starts, so it must not
  // trip the guard below with a message that misdirects them.
  const effectiveEndsTime = allDay ? '' : endsTime || '23:59'
  const endsAt = endsDate ? toParisInstant(endsDate, effectiveEndsTime) : null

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
    // update() matching zero rows is not a PostgREST error — it happens
    // silently for e.g. a publisher suspended mid-session, whose write RLS
    // now refuses. Without .select() and a length check here, that write
    // falls through to the redirect below and reports success on a change
    // that never landed. This checks the write's own outcome; it is not a
    // second copy of the is_publisher() rule, so there is nothing to drift.
    const { data, error } = await supabase.from('events').update(row).eq('id', id).select('id')
    if (error || !data?.length) return { error: "L'enregistrement a échoué." }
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

  // Same reasoning as the update branch above: delete() matching zero rows
  // is not an error, so without .select() a refused delete (e.g. RLS on a
  // suspended publisher) would redirect as if the row were gone.
  const { data, error } = await supabase.from('events').delete().eq('id', id).select('id')
  if (error || !data?.length) return { error: 'La suppression a échoué.' }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}
