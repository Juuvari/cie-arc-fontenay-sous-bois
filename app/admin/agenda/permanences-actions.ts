'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import { countSessions, generateSessions, parseSlots, parseTarget, parseWeekdays } from '@/lib/sessions'

/**
 * No is_publisher() check anywhere in this file. The write policies on
 * event_sessions and session_signups are the gate; re-checking here would
 * create a second definition free to drift from the first. A non-publisher's
 * write simply affects no rows. Same reasoning as app/admin/agenda/actions.ts.
 */
function revalidateRoster(eventId: string, slug: string) {
  revalidatePath(`/admin/agenda/${eventId}/permanences`)
  if (slug) revalidatePath(`/agenda/${slug}`)
}

// Above this many (date, slot) pairs, generateRoster refuses rather than
// generating and inserting them. A season of daily double half-days (365
// days × 2 slots) is about 730; this is roughly ten years of that, which is
// already absurd for one event, and it is small enough that a typo'd year
// ('2226' for '2026', or a hand-crafted request spanning centuries) is
// rejected outright.
//
// The check runs against countSessions() — computed arithmetically, no
// array — BEFORE calling generateSessions(), not after. A hand-crafted
// from=1000-01-01&to=9999-12-31 with every weekday and both slots would
// have generateSessions() build on the order of 6.5 million objects; by the
// time a post-hoc `generated.length > MAX` check ran, the damage (seconds
// of blocked event loop, a gigabyte-scale allocation) would already be
// done for a request that was always going to be refused.
const MAX_GENERATED_SESSIONS = 5000

export async function generateRoster(formData: FormData) {
  const supabase = await createServerClient()

  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const from = String(formData.get('from') ?? '')
  const to = String(formData.get('to') ?? '')
  const target = parseTarget(formData.get('target'))
  const weekdays = parseWeekdays(formData.getAll('weekdays'))
  const slots = parseSlots(formData.getAll('slots'))

  if (!eventId) return { error: 'Événement inconnu.' }
  if (!from || !to) return { error: 'Les deux dates sont obligatoires.' }
  if (!Number.isInteger(target) || target < 0) {
    return { error: 'Le nombre de personnes doit être un entier positif.' }
  }
  if (weekdays.length === 0) return { error: 'Choisissez au moins un jour de la semaine.' }
  if (slots.length === 0) return { error: 'Choisissez au moins une demi-journée.' }

  const count = countSessions(from, to, weekdays, slots)
  if (count === 0) {
    return { error: 'Aucune demi-journée dans cette période. Vérifiez les dates.' }
  }
  if (count > MAX_GENERATED_SESSIONS) {
    return {
      error: `Trop de demi-journées entre le ${from} et le ${to} (${count}). Vérifiez les dates.`,
    }
  }

  const generated = generateSessions(from, to, weekdays, slots)
  // Belt and braces: countSessions() and generateSessions() compute the
  // same thing two different ways (arithmetic vs. a per-day loop), so if
  // they ever disagreed this is what would catch it — the insert below
  // must never run on a payload this large just because the cheap check
  // above missed it.
  if (generated.length > MAX_GENERATED_SESSIONS) {
    return {
      error: `Trop de demi-journées entre le ${from} et le ${to} (${generated.length}). Vérifiez les dates.`,
    }
  }

  // on conflict do nothing, never read-then-write: re-running the generator
  // after the club adds a week must add what is missing and leave the rest —
  // including its signups — untouched. The unique constraint does that work.
  const { error } = await supabase.from('event_sessions').upsert(
    generated.map((session) => ({
      event_id: eventId,
      session_date: session.sessionDate,
      slot: session.slot,
      target,
    })),
    { onConflict: 'event_id,session_date,slot', ignoreDuplicates: true },
  )

  if (error) {
    console.error('generateRoster failed:', error)
    return { error: 'Génération impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function updateSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const target = parseTarget(formData.get('target'))
  const note = String(formData.get('note') ?? '').trim()

  if (!sessionId) return { error: 'Permanence inconnue.' }
  if (!Number.isInteger(target) || target < 0) {
    return { error: 'Le nombre de personnes doit être un entier positif.' }
  }

  const { error } = await supabase
    .from('event_sessions')
    .update({ target, note })
    .eq('id', sessionId)

  if (error) {
    console.error('updateSession failed:', error)
    return { error: 'Modification impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function deleteSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!sessionId) return { error: 'Permanence inconnue.' }

  // Signups go with it, via the FK's on delete cascade. The button says so.
  const { error } = await supabase.from('event_sessions').delete().eq('id', sessionId)

  if (error) {
    console.error('deleteSession failed:', error)
    return { error: 'Suppression impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

/** The board adding someone who phoned the president instead of using the site. */
export async function addMemberToSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const memberId = String(formData.get('memberId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')

  if (!sessionId) return { error: 'Permanence inconnue.' }
  if (!memberId) return { error: 'Choisissez un membre.' }

  const { error } = await supabase
    .from('session_signups')
    .insert({ session_id: sessionId, profile_id: memberId })

  if (error && error.code !== '23505') {
    console.error('addMemberToSession failed:', error)
    return { error: 'Inscription impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

export async function removeMemberFromSession(formData: FormData) {
  const supabase = await createServerClient()

  const sessionId = String(formData.get('sessionId') ?? '')
  const memberId = String(formData.get('memberId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')

  if (!sessionId || !memberId) return { error: 'Permanence inconnue.' }

  const { error } = await supabase
    .from('session_signups')
    .delete()
    .eq('session_id', sessionId)
    .eq('profile_id', memberId)

  if (error) {
    console.error('removeMemberFromSession failed:', error)
    return { error: 'Retrait impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
