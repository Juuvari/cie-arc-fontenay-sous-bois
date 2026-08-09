import { createClient } from '@supabase/supabase-js'

/**
 * Uses the service role because registration_rate_limit has RLS enabled and
 * no policies — it must be unreachable from the browser.
 */
function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/**
 * True means refuse this registration.
 *
 * DELIBERATELY FAILS CLOSED, unlike lib/rate-limit.ts's contact limiter,
 * which fails open and documents why. The two are different on purpose and
 * must not be "made consistent":
 *
 *   - A dropped contact enquiry is recoverable: the sender can telephone,
 *     and the club loses one message.
 *   - A registration session has a HARD capacity. If the counter is
 *     unreachable and this returned false, a script could fill every place
 *     for the prix général, and a volunteer would have to identify and
 *     delete the junk by hand before the event — while real archers were
 *     told "complet".
 *
 * Never log the IP or its hash, only that the check failed.
 */
export async function isRegistrationRateLimited(
  hashedIp: string,
  windowMinutes = 60,
  max = 5,
): Promise<boolean> {
  const supabase = adminClient()
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()

  const { count, error: countError } = await supabase
    .from('registration_rate_limit')
    .select('id', { count: 'exact', head: true })
    .eq('hashed_ip', hashedIp)
    .gte('created_at', since)

  if (countError) {
    console.error('registration_rate_limit count failed, refusing:', countError.message)
    return true
  }

  if ((count ?? 0) >= max) return true

  const { error: insertError } = await supabase
    .from('registration_rate_limit')
    .insert({ hashed_ip: hashedIp })

  if (insertError) {
    // An attempt that cannot be recorded is an attempt that cannot be
    // counted next time, so allowing it would make the limit unbounded.
    console.error('registration_rate_limit insert failed, refusing:', insertError.message)
    return true
  }

  return false
}
