import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { listAllUserEmails } from '@/lib/members'

const WINDOW_MINUTES = 15
const WINDOW_MS = WINDOW_MINUTES * 60_000

function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/**
 * Best-effort: a failure here must never break a signup. The pending count
 * in the admin navigation (lib/members.ts, countPending()) is the reliable
 * channel; this is only the prompt.
 *
 * The rate limit is a claim, not a count: the caller inserts its fifteen-
 * minute bucket with `on conflict (bucket) do nothing` and sends only if
 * that insert actually returned a row. A hundred concurrent signups landing
 * in the same bucket all attempt the same insert; exactly one wins it and
 * sends, because the database — not a prior read — arbitrates the race.
 * Counting recent rows and then deciding would be check-then-act: at READ
 * COMMITTED every one of those hundred callers would see zero recent
 * notifications and all would send.
 */
export async function notifyAdminsOfSignup(): Promise<void> {
  try {
    const supabase = adminClient()

    const bucket = new Date(Math.floor(Date.now() / WINDOW_MS) * WINDOW_MS).toISOString()

    const { data: claimed, error: claimError } = await supabase
      .from('signup_notification_log')
      .upsert({ bucket }, { onConflict: 'bucket', ignoreDuplicates: true })
      .select('bucket')

    if (claimError) {
      console.error('notifyAdminsOfSignup failed to claim bucket:', claimError.message)
      return
    }

    // No row came back: another caller already claimed this bucket. Stay
    // silent — the pending count in the admin nav is the reliable channel.
    if (!claimed || claimed.length === 0) return

    // The claim above is already burned for this bucket, so a failure from
    // here on costs a silent fifteen-minute window rather than reopening
    // the flood — but that only holds if a failed read here does not go on
    // to send anyway. Sending "0 demande(s)" because the count query failed
    // would be actively misleading, and nothing corrects it until the next
    // bucket. Bail instead, same as the claim and the user-list errors
    // already do.
    const { count: pending, error: pendingError } = await supabase
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')

    if (pendingError) {
      // Logged whole, not as `.message`: this is a `head: true` request, so
      // PostgREST returns no body and `.message` is the empty string — the
      // operator debugging a quiet notification window would get a log line
      // with nothing after the colon.
      console.error('notifyAdminsOfSignup failed to read pending count:', pendingError)
      return
    }

    const { data: admins, error: adminsError } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .eq('status', 'approved')

    if (adminsError) {
      console.error('notifyAdminsOfSignup failed to read admins:', adminsError.message)
      return
    }

    if (!admins?.length) return

    const { emailById, error: usersError } = await listAllUserEmails(supabase)
    if (usersError) {
      console.error('notifyAdminsOfSignup failed to read auth users:', usersError.message)
      return
    }

    const recipients = admins
      .map((a) => emailById?.get(a.id) ?? '')
      .filter(Boolean)

    const apiKey = process.env.RESEND_API_KEY
    const from = process.env.CONTACT_SENDER
    if (!apiKey || !from || recipients.length === 0) return

    const resend = new Resend(apiKey)
    const subject = `Compagnie d'Arc — ${pending ?? 0} demande(s) d'accès en attente`
    const text =
      `${pending ?? 0} demande(s) d'accès attendent votre validation.\n\n` +
      `Gérez-les depuis l'administration du site, section « Membres ».`

    // Sent separately per admin, not one message with every admin in `to:`
    // — a shared header would put every administrator's address in every
    // other one's inbox.
    for (const to of recipients) {
      await resend.emails.send({ from, to, subject, text })
    }
  } catch (error) {
    console.error('notifyAdminsOfSignup failed:', (error as Error).message)
  }
}
