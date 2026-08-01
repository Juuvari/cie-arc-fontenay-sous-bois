import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'

export function hashIp(ip: string, salt: string): string {
  return createHash('sha256').update(`${salt}:${ip}`).digest('hex')
}

/**
 * Uses the service role because contact_rate_limit has RLS enabled and no
 * policies — it must be unreachable from the browser.
 */
function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

export async function isRateLimited(
  hashedIp: string,
  windowMinutes = 60,
  max = 5,
): Promise<boolean> {
  const supabase = adminClient()
  const since = new Date(Date.now() - windowMinutes * 60_000).toISOString()

  const { count, error: countError } = await supabase
    .from('contact_rate_limit')
    .select('id', { count: 'exact', head: true })
    .eq('hashed_ip', hashedIp)
    .gte('created_at', since)

  // Deliberate fail-open: if the counter table is unreachable or
  // misconfigured, this is a club recruiting form — "comment s'inscrire ?"
  // — and silently dropping a legitimate enquiry is worse than allowing
  // unlimited sends until the outage is fixed. Never log the IP or its
  // hash, only that the check failed.
  if (countError) {
    console.error('contact_rate_limit count query failed, allowing send:', countError.message)
    return false
  }

  if ((count ?? 0) >= max) return true

  const { error: insertError } = await supabase
    .from('contact_rate_limit')
    .insert({ hashed_ip: hashedIp })

  if (insertError) {
    console.error('contact_rate_limit insert failed:', insertError.message)
  }

  return false
}
