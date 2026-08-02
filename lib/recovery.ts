export const RECOVERY_DESTINATION = '/mot-de-passe/nouveau'

/**
 * How long a recovery link's authorisation to change the password lasts,
 * in seconds, measured from the moment the link was followed.
 */
export const RECOVERY_WINDOW_SECONDS = 900 // 15 minutes

/**
 * Whether a session was established by following a reset link, recently.
 *
 * The signal is the session's own `amr` claim: a session created by
 * exchanging a recovery code carries `{ method: 'recovery' }`, while an
 * ordinary password login carries `{ method: 'password' }`, a magic link
 * `'magiclink'`, and an implicit-flow email verification `'otp'`. Only the
 * real recovery exchange produces `'recovery'`, so this binds the
 * authorisation to that session and to the user who owns it — unlike the
 * cookie this replaced, which held a constant and could be inherited by any
 * later session in the same browser.
 *
 * The time bound is separate and necessary. `amr` survives token refresh
 * with its original timestamp, refresh rotation is unbounded, and the
 * session cookie lasts about a year — so without this the authorisation to
 * change the password would effectively never expire. The realistic case is
 * a member who opens a reset link on a shared club machine, wanders off
 * without signing out, and leaves the next person able to set a new
 * password. Holding that session is already access; this stops it from
 * becoming permanent takeover.
 *
 * Every deviation fails closed: a string-array `amr` (entries are strings,
 * not objects), a missing claim, a null entry, an absent or non-numeric
 * timestamp, and a timestamp in the future all return false.
 */
export function isRecentRecovery(amr: unknown, nowSeconds: number): boolean {
  if (!Array.isArray(amr)) return false

  return amr.some((entry) => {
    if (typeof entry !== 'object' || entry === null) return false

    const { method, timestamp } = entry as { method?: unknown; timestamp?: unknown }
    if (method !== 'recovery') return false
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return false

    const age = nowSeconds - timestamp
    return age >= 0 && age < RECOVERY_WINDOW_SECONDS
  })
}
