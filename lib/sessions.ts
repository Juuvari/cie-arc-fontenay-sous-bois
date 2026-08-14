/**
 * Half-day sessions beneath an event — the prix général's permanences.
 *
 * Everything here is pure: no database, no clock, no Date.now(). A session
 * is a DATE and a half-day, never an instant, so nothing in this file may
 * reach for lib/paris-time.ts. All arithmetic runs in UTC because UTC has no
 * DST, which makes "add one day" mean exactly that on every day of the year.
 */

export type Slot = 'matin' | 'apres_midi'

export type GeneratedSession = {
  /** 'YYYY-MM-DD' */
  sessionDate: string
  slot: Slot
}

export const SLOT_LABELS: Record<Slot, string> = {
  matin: 'Matin',
  apres_midi: 'Après-midi',
}

// Above this many ids, updateSessions (app/admin/agenda/permanences-actions.ts)
// refuses the bulk write outright: supabase-js's .in('id', ids) becomes a
// PostgREST query-string filter on the PATCH request, one uuid at roughly 43
// bytes once URL-encoded, and a larger list risks a request line reverse
// proxies reject. Declared here rather than in permanences-actions.ts (a
// 'use server' file, which may only export async functions) so the one
// number backs both the server's hard refusal and the client's own cap —
// RosterEditor.tsx disables the apply button above this count instead of
// letting a publisher submit something the server will certainly reject.
export const MAX_BULK_UPDATE_SESSIONS = 200

// A generous cap for "accueil à partir de 9h" style text, not a hard
// technical limit — the per-session note field has none at all, but the
// bulk path multiplies whatever it receives across every ticked half-day,
// so a runaway paste here has up to MAX_BULK_UPDATE_SESSIONS' worth of the
// blast radius of the per-session field. 500 characters is several
// sentences, well past what a permanence note has ever needed, while still
// catching a pasted paragraph.
//
// Declared here, next to MAX_BULK_UPDATE_SESSIONS, for the same reason that
// one lives here rather than in permanences-actions.ts: one number must back
// both RosterEditor.tsx's `maxLength` and updateSessions' own refusal, and a
// 'use server' file may only export async functions. `maxLength` alone is a
// DOM constraint a crafted request ignores outright — the column is
// unbounded `text` and updateSessions performed no length check of its own
// until this constant gave it one.
export const BULK_NOTE_MAX_LENGTH = 500

/** matin always before apres_midi, whatever order the caller supplied. */
const SLOT_ORDER: Slot[] = ['matin', 'apres_midi']

const DAY_MS = 86_400_000
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** epoch ms → 'YYYY-MM-DD', read back in UTC. */
function isoDate(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * 'YYYY-MM-DD' → epoch ms at UTC midnight, or null if unparseable.
 *
 * Date.parse's ISO parser checks the month is 01-12 but not the day
 * against that month's real length: '2026-02-30' silently becomes 2 March.
 * A caller passing that through generateSessions would get a session on a
 * different date than requested — a wrong calendar entry for a real club,
 * created silently. The round trip below catches it: if reformatting the
 * parsed instant doesn't reproduce the input, the input named a date that
 * does not exist.
 */
function utcMidnight(iso: string): number | null {
  if (!ISO_DATE.test(iso)) return null
  const ms = Date.parse(`${iso}T00:00:00Z`)
  if (Number.isNaN(ms)) return null
  return isoDate(ms) === iso ? ms : null
}

/**
 * How many (date, slot) pairs generateSessions(from, to, weekdays, slots)
 * would produce, computed arithmetically over the range — no per-day loop,
 * no array. This exists so a caller can reject an oversized request (a
 * typo'd year, or a hand-crafted `from=1000-01-01&to=9999-12-31`) before
 * generateSessions builds the array: for that span, at every weekday and
 * both slots, generateSessions would allocate on the order of 6.5 million
 * objects — seconds of blocked event loop and a gigabyte-scale allocation
 * for a request that was always going to be refused. Computing the count
 * first costs nothing, however wide the range.
 *
 * Mirrors generateSessions' own rules: an empty selection, an unparseable
 * date, or an end before the start all count as 0.
 */
export function countSessions(
  from: string,
  to: string,
  weekdays: number[],
  slots: Slot[],
): number {
  const start = utcMidnight(from)
  const end = utcMidnight(to)
  if (start === null || end === null || end < start) return 0

  const wanted = new Set(weekdays)
  const slotCount = SLOT_ORDER.filter((slot) => slots.includes(slot)).length
  if (wanted.size === 0 || slotCount === 0) return 0

  const totalDays = Math.floor((end - start) / DAY_MS) + 1
  const startWeekday = new Date(start).getUTCDay()

  let dayCount = 0
  for (const weekday of wanted) {
    // Days from `start` to the first occurrence of this weekday, then one
    // more for every full week that fits in what's left.
    const offset = (weekday - startWeekday + 7) % 7
    if (offset >= totalDays) continue
    dayCount += Math.floor((totalDays - offset - 1) / 7) + 1
  }

  return dayCount * slotCount
}

/**
 * Every (date, slot) pair in the inclusive range that falls on one of the
 * chosen weekdays (0 = Sunday … 6 = Saturday).
 *
 * An empty selection, an unparseable date, or an end before the start all
 * yield an empty array rather than a throw. The admin form is where an
 * impossible range becomes a message to a human; here it is simply a range
 * containing nothing.
 *
 * Callers taking untrusted from/to — a form, a hand-crafted request — must
 * check countSessions() against a bound first: this function has no cap of
 * its own and will build the full array for however wide a range it's given.
 */
export function generateSessions(
  from: string,
  to: string,
  weekdays: number[],
  slots: Slot[],
): GeneratedSession[] {
  const start = utcMidnight(from)
  const end = utcMidnight(to)
  if (start === null || end === null || end < start) return []

  const wanted = new Set(weekdays)
  const orderedSlots = SLOT_ORDER.filter((slot) => slots.includes(slot))
  if (wanted.size === 0 || orderedSlots.length === 0) return []

  const out: GeneratedSession[] = []
  for (let ms = start; ms <= end; ms += DAY_MS) {
    if (!wanted.has(new Date(ms).getUTCDay())) continue
    const sessionDate = isoDate(ms)
    for (const slot of orderedSlots) {
      out.push({ sessionDate, slot })
    }
  }
  return out
}

/** Form input is whatever the caller sent. Keep the recognised, drop the rest. */
export function parseSlots(raw: FormDataEntryValue[]): Slot[] {
  const seen = raw.map(String)
  return SLOT_ORDER.filter((slot) => seen.includes(slot))
}

export function parseWeekdays(raw: FormDataEntryValue[]): number[] {
  const out: number[] = []
  for (const value of raw) {
    const day = Number(String(value))
    if (Number.isInteger(day) && day >= 0 && day <= 6 && !out.includes(day)) {
      out.push(day)
    }
  }
  return out
}

/**
 * A cleared `<input type="number">` submits `''`, not `null` — so a naive
 * `Number(formData.get('target') ?? 1)` never falls back to 1, because `??`
 * only fires on `null`/`undefined`. `Number('')` is `0`, a valid integer
 * >= 0, so it would silently pass validation and write target = 0 for the
 * generator or an edited half-day. Both the absent field and the emptied
 * one therefore default to 1: "no answer" and "the answer was erased" mean
 * the same thing here, and neither means zero. A publisher who genuinely
 * wants a half-day nobody need staff types 0, which passes through
 * untouched.
 *
 * `.trim()` before the empty-string check for the same reason: `Number(' ')`,
 * `Number('\t')` and `Number('\n')` are all `0` too — JavaScript's numeric
 * coercion treats whitespace-only strings as empty. An `<input
 * type="number">` cannot produce that, but a hand-crafted `target=%20`
 * request can, and it would land on the identical silent target = 0 this
 * function exists to prevent. The threat model here has to match the one
 * that justified this fix living in the action's data path in the first
 * place: untrusted input, not just untrusted markup.
 */
export function parseTarget(raw: FormDataEntryValue | null): number {
  if (raw === null) return 1
  const str = String(raw).trim()
  return str === '' ? 1 : Number(str)
}

/**
 * Like parseTarget, but an absent or blank field means 0.
 *
 * A blank "Personnes" box means "I did not answer", and 1 is the safe
 * reading. A blank "Places" box means "no public places", and defaulting it
 * to 1 would open a session to the public by accident. Whitespace is
 * trimmed for the same reason parseTarget trims it: Number(' ') is 0, which
 * would be right here by luck rather than intent.
 */
export function parsePlaces(raw: FormDataEntryValue | null): number {
  if (raw === null) return 0
  const str = String(raw).trim()
  return str === '' ? 0 : Number(str)
}

const DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  // The date carries no timezone, so it is read back in the one it was
  // built in. Without this the formatter uses the host's zone and a date
  // west of Greenwich renders as the day before.
  timeZone: 'UTC',
})

/** '2026-05-16' → 'samedi 16 mai 2026'. */
export function formatSessionDate(sessionDate: string): string {
  const ms = utcMidnight(sessionDate)
  if (ms === null) return sessionDate
  return DATE_FORMAT.format(new Date(ms))
}
