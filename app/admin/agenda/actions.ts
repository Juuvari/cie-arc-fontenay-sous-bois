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

  const visibility = String(formData.get('visibility') ?? '')
  // Coercing an unrecognised value to 'brouillon' would be harmless on a
  // create but silent on an edit: a replayed request carrying a mangled or
  // stale `visibility` would take a live event off the site with a 303 and
  // no one told. Rejecting instead makes that request fail loudly, the same
  // way a bad weekday or category slug already does.
  if (!(VISIBILITIES as readonly string[]).includes(visibility)) {
    return { error: 'La visibilité est invalide.' }
  }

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

/**
 * A recurring rule has no instant of its own — only its occurrences do, and
 * those are built by expandSeries() at read time (lib/recurrence.ts). So
 * unlike saveEvent, this writes the plain `time`/`date` strings the form
 * provides straight through: no toParisInstant, no timezone conversion.
 *
 * No is_publisher() check here either, for the same reason as saveEvent:
 * "publishers write series" is the gate, and re-checking would create a
 * second definition that can drift from the first.
 */
export async function saveSeries(formData: FormData) {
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
  const weekdayRaw = String(formData.get('weekday') ?? '')
  const startsTime = String(formData.get('startsTime') ?? '')
  const endsTime = String(formData.get('endsTime') ?? '').trim()
  const seasonStart = String(formData.get('seasonStart') ?? '')
  const seasonEnd = String(formData.get('seasonEnd') ?? '')

  const visibility = String(formData.get('visibility') ?? '')
  // Same reasoning as saveEvent: coercing a bad value to 'brouillon' would
  // silently unpublish a live series on a replayed edit. Reject instead.
  if (!(VISIBILITIES as readonly string[]).includes(visibility)) {
    return { error: 'La visibilité est invalide.' }
  }

  if (!title) return { error: 'Le titre est obligatoire.' }
  if (!categorySlug) return { error: 'La catégorie est obligatoire.' }

  const weekday = Number(weekdayRaw)
  if (!Number.isInteger(weekday) || weekday < 1 || weekday > 7) {
    return { error: 'Le jour de la semaine est invalide.' }
  }

  if (!startsTime) return { error: "L'heure de début est obligatoire." }
  if (!seasonStart || !seasonEnd) return { error: 'Les dates de saison sont obligatoires.' }

  // Plain string comparison, not Date parsing: 'HH:MM' and 'YYYY-MM-DD' both
  // sort lexically the same as chronologically, and comparing them as
  // strings is what keeps this free of any timezone conversion.
  if (endsTime && endsTime <= startsTime) {
    return { error: "L'heure de fin doit suivre l'heure de début." }
  }
  if (seasonEnd < seasonStart) {
    return { error: 'La fin de saison ne peut pas précéder le début.' }
  }

  let content: unknown
  try {
    content = JSON.parse(String(formData.get('content') ?? '{}'))
  } catch {
    return { error: "Le contenu de l'éditeur est illisible." }
  }

  const row = {
    title,
    excerpt,
    place,
    category_slug: categorySlug,
    visibility,
    weekday,
    starts_time: startsTime,
    ends_time: endsTime || null,
    season_start: seasonStart,
    season_end: seasonEnd,
    content: content as Json,
  }

  if (id) {
    // Same reasoning as saveEvent's update branch: a write matching zero
    // rows is not a PostgREST error, so this checks the write's own outcome.
    const { data, error } = await supabase
      .from('event_series')
      .update(row)
      .eq('id', id)
      .select('id')
    if (error || !data?.length) return { error: "L'enregistrement a échoué." }
  } else {
    // Matches the update branch above, deleteSeries, addSeriesException and
    // removeSeriesException: infer success from the write's own outcome,
    // not merely the absence of an error. Safe either way today — an
    // RLS-refused insert raises 42501 — but this keeps every write in the
    // file to the one pattern its comments describe.
    const { data, error } = await supabase
      .from('event_series')
      .insert({ ...row, author_id: user.id })
      .select('id')
    if (error || !data?.length) return { error: "L'enregistrement a échoué." }
  }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}

export async function deleteSeries(formData: FormData) {
  const supabase = await createServerClient()
  const id = String(formData.get('id') ?? '')
  if (!id) return { error: 'Série introuvable.' }

  // The `on delete cascade` on event_series_exceptions.series_id removes its
  // exceptions along with it. Same zero-rows-is-not-an-error reasoning as
  // deleteEvent.
  const { data, error } = await supabase.from('event_series').delete().eq('id', id).select('id')
  if (error || !data?.length) return { error: 'La suppression a échoué.' }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect('/admin/agenda')
}

/**
 * Never project `reason` here, and never use a bare `.select()`: the
 * table-level grant for authenticated excludes `reason` from SELECT (see
 * 0009_events.sql), so either would fail with 42501 even though the INSERT
 * itself, including `reason`, succeeds. `.select('cancelled_on')` alone is
 * enough to confirm the row landed.
 */
export async function addSeriesException(formData: FormData) {
  const supabase = await createServerClient()
  const seriesId = String(formData.get('seriesId') ?? '')
  const cancelledOn = String(formData.get('cancelledOn') ?? '')
  const reason = String(formData.get('reason') ?? '').trim()

  if (!seriesId) return { error: 'Série introuvable.' }
  if (!cancelledOn) return { error: 'La date est obligatoire.' }

  const { data, error } = await supabase
    .from('event_series_exceptions')
    .insert({ series_id: seriesId, cancelled_on: cancelledOn, reason: reason || null })
    .select('cancelled_on')

  if (error) {
    return error.code === '23505'
      ? { error: 'Cette date est déjà annulée.' }
      : { error: "L'enregistrement a échoué." }
  }
  if (!data?.length) return { error: "L'enregistrement a échoué." }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect(`/admin/agenda/series/${seriesId}`)
}

/** Same `reason`-free projection rule as addSeriesException above. */
export async function removeSeriesException(formData: FormData) {
  const supabase = await createServerClient()
  const seriesId = String(formData.get('seriesId') ?? '')
  const cancelledOn = String(formData.get('cancelledOn') ?? '')

  if (!seriesId || !cancelledOn) return { error: 'Date annulée introuvable.' }

  const { data, error } = await supabase
    .from('event_series_exceptions')
    .delete()
    .eq('series_id', seriesId)
    .eq('cancelled_on', cancelledOn)
    .select('cancelled_on')

  if (error || !data?.length) return { error: 'La suppression a échoué.' }

  revalidatePath('/agenda')
  revalidatePath('/espace-membres/agenda')
  revalidatePath('/admin/agenda')
  revalidatePath('/')
  redirect(`/admin/agenda/series/${seriesId}`)
}
