'use server'

import { revalidatePath } from 'next/cache'
import { createServerClient } from '@/lib/supabase/server'
import type { TablesUpdate } from '@/lib/supabase/types'
import {
  BULK_NOTE_MAX_LENGTH,
  countSessions,
  generateSessions,
  MAX_BULK_UPDATE_SESSIONS,
  parsePlaces,
  parseSlots,
  parseTarget,
  parseWeekdays,
} from '@/lib/sessions'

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
  const publicRegistration = formData.get('publicRegistration') === 'on'
  const publicCapacity = parsePlaces(formData.get('publicCapacity'))

  if (!sessionId) return { error: 'Permanence inconnue.' }
  if (!Number.isInteger(target) || target < 0) {
    return { error: 'Le nombre de personnes doit être un entier positif.' }
  }
  if (!Number.isInteger(publicCapacity) || publicCapacity < 0) {
    return { error: 'Le nombre de places doit être un entier positif.' }
  }

  const { error } = await supabase
    .from('event_sessions')
    .update({
      target,
      note,
      public_registration: publicRegistration,
      public_capacity: publicCapacity,
    })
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

/** A visiting archer who phones to cancel is removed here; their place returns to the pool. */
export async function deleteRegistration(formData: FormData) {
  const supabase = await createServerClient()

  const registrationId = String(formData.get('registrationId') ?? '')
  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  if (!registrationId) return { error: 'Inscription inconnue.' }

  // An RPC, not a direct .delete(). Task 1 established that `authenticated`
  // holds NO grant at all on session_registrations — the table is reachable
  // only through security-definer functions, so that a publisher's PostgREST
  // session cannot read every visiting archer's name, email and phone across
  // every session. A `.delete()` here would fail with permission denied.
  //
  // (The first draft of this plan kept a direct delete behind a publisher
  // DELETE policy with no SELECT policy. That silently deletes ZERO rows: a
  // SELECT *policy*, not merely the grant, is required for the row scan a
  // DELETE's WHERE performs. Verified at the raw-SQL level, below PostgREST.)
  //
  // cancel_registration checks is_publisher() itself, so there is no
  // membership check here — the same stance as every other action in this
  // file.
  const { data, error } = await supabase.rpc('cancel_registration', {
    p_registration_id: registrationId,
  })

  if (error) {
    console.error('deleteRegistration failed:', error)
    return { error: 'Suppression impossible.' }
  }

  // false means either "not a publisher" or "no such row". Both are the same
  // answer to the caller, deliberately: a non-publisher must not learn
  // whether a registration id exists.
  if (data !== true) {
    return { error: 'Suppression impossible.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}

/**
 * Apply one set of settings to many half-days at once.
 *
 * Thirty half-days for the prix général meant thirty saves. This is one
 * round trip.
 *
 * Only the settings whose `appliquer` box is ticked become columns in the
 * patch. An unticked setting is not written as a default — it never appears
 * in the UPDATE at all, so a half-day the publisher tuned by hand keeps its
 * note and its numbers.
 *
 * No is_publisher() check, as everywhere else in this file: the write policy
 * on event_sessions is the gate.
 */

// MAX_BULK_UPDATE_SESSIONS lives in lib/sessions.ts, not here: a bound of
// its own, not MAX_GENERATED_SESSIONS above (the two guard different
// things, and reusing one for both would mean changing either's reasoning
// silently changes the other's limit), and declared in a plain module
// rather than this 'use server' file so RosterEditor.tsx can import the
// same number to disable its apply button before a publisher can submit a
// selection the server will certainly refuse.
//
// .in('id', ids) becomes a PostgREST query-string filter — each uuid is 36
// characters plus a separator, roughly 43 bytes once the filter's quoting is
// URL-encoded. MAX_GENERATED_SESSIONS' 5000 would make that a ~215 KB URL,
// well past what most reverse proxies allow in a request line. The prix
// général's whole season is about 30 half-days, and one event realistically
// never reaches even a few hundred — weekly training runs as a *series* of
// events, not as hundreds of sessions under one. 200 ids is ~8.6 KB: several
// times any real bulk selection, while staying an order of magnitude under
// typical proxy limits.

export async function updateSessions(formData: FormData) {
  const supabase = await createServerClient()

  const eventId = String(formData.get('eventId') ?? '')
  const slug = String(formData.get('slug') ?? '')
  const sessionIds = formData
    .getAll('sessionIds')
    .map((value) => String(value))
    .filter(Boolean)

  if (!eventId) return { error: 'Événement inconnu.' }
  if (sessionIds.length === 0) return { error: 'Cochez au moins une demi-journée.' }

  // The screen cannot produce more ids than the event has half-days; a
  // hand-crafted request can.
  if (sessionIds.length > MAX_BULK_UPDATE_SESSIONS) {
    return { error: 'Trop de demi-journées sélectionnées.' }
  }

  const patch: TablesUpdate<'event_sessions'> = {}

  if (formData.get('applyTarget') === 'on') {
    const target = parseTarget(formData.get('target'))
    if (!Number.isInteger(target) || target < 0) {
      return { error: 'Le nombre de personnes doit être un entier positif.' }
    }
    patch.target = target
  }

  if (formData.get('applyNote') === 'on') {
    const note = String(formData.get('note') ?? '').trim()
    // maxLength on the input is a DOM constraint a crafted request ignores
    // outright — the column is unbounded `text`, and this bulk path writes
    // whatever it receives across up to MAX_BULK_UPDATE_SESSIONS rows at
    // once. BULK_NOTE_MAX_LENGTH backs both that maxLength and this refusal.
    if (note.length > BULK_NOTE_MAX_LENGTH) {
      return { error: `La note dépasse ${BULK_NOTE_MAX_LENGTH} caractères.` }
    }
    patch.note = note
  }

  if (formData.get('applyPublicRegistration') === 'on') {
    // Ticked `appliquer` with the box itself unticked closes every selected
    // half-day. That is deliberate, and it is why each setting carries its
    // own checkbox: otherwise an unticked box cannot be told apart from
    // "leave this alone". Closing does not delete registrations — cycle 6
    // keeps them visible under "fermée, mais N inscription(s) subsiste(nt)".
    patch.public_registration = formData.get('publicRegistration') === 'on'
  }

  if (formData.get('applyPublicCapacity') === 'on') {
    const places = parsePlaces(formData.get('publicCapacity'))
    if (!Number.isInteger(places) || places < 0) {
      return { error: 'Le nombre de places doit être un entier positif.' }
    }
    patch.public_capacity = places
  }

  if (Object.keys(patch).length === 0) {
    return { error: 'Cochez au moins un réglage à appliquer.' }
  }

  const { data, error } = await supabase
    .from('event_sessions')
    .update(patch)
    .in('id', sessionIds)
    // A publisher may edit any session, so without this a crafted request
    // could reach half-days belonging to another event. Not a privilege
    // escalation — the caller is already a publisher — but an action's
    // blast radius should match the screen it came from.
    .eq('event_id', eventId)
    .select('id')

  if (error) {
    // Logs only the code, not the whole error object as this file's other
    // actions do: the object can include the failed statement's bound
    // parameters, and here those parameters are the ids of every half-day
    // being bulk-edited plus whatever note text was typed — nothing a
    // server log needs verbatim to diagnose a failure.
    console.error('updateSessions failed:', error.code)
    return { error: 'Modification impossible.' }
  }

  // An UPDATE that matches nothing succeeds with no error. Reporting that
  // as success is how cycle 6 nearly shipped a cancellation button that
  // appeared to work and did nothing.
  if ((data ?? []).length === 0) {
    return { error: 'Aucune demi-journée modifiée.' }
  }

  revalidateRoster(eventId, slug)
  return { error: null }
}
