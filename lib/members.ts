import { createClient } from '@supabase/supabase-js'
import { createServerClient } from '@/lib/supabase/server'
import type { MemberStatus } from '@/lib/auth-status'

export type MemberRow = {
  id: string
  displayName: string
  email: string
  role: 'member' | 'author' | 'admin'
  status: MemberStatus
  signupMessage: string | null
  createdAt: string
  bureauRole: string | null
  titre: string | null
}

/**
 * Email lives on auth.users, which is only reachable with the service role.
 * Server-only — never import this from a client component, and never let
 * its return value (or lib/members.ts itself) reach one as a prop chain
 * that skips this file's own gate.
 */
function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  )
}

/**
 * listUsers() paginates and defaults to 50 users per page. A club will pass
 * that soon, so this pages through every result rather than reading only
 * the first call — otherwise members past the 50th silently render with no
 * email at all, with nothing on the page to say why.
 */
export async function listAllUserEmails(
  supabase: ReturnType<typeof adminClient>,
): Promise<{ emailById: Map<string, string>; error: null } | { emailById: null; error: { message: string } }> {
  const perPage = 200
  const emailById = new Map<string, string>()
  let page = 1

  for (;;) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage })
    if (error) return { emailById: null, error }

    for (const u of data.users) emailById.set(u.id, u.email ?? '')
    if (data.users.length < perPage) break
    page += 1
  }

  return { emailById, error: null }
}

export async function listMembers(): Promise<{
  pending: MemberRow[]
  members: MemberRow[]
  forbidden: boolean
  unavailable: boolean
}> {
  const empty = { pending: [], members: [] }

  // The caller's session, not the service role: is_admin() is the single
  // definition of "admin" and this must never drift from it. Checked here
  // rather than in the page because the privileged client is created here
  // — authorisation and privilege belong in the same place, or a future
  // page gets the second without the first. /admin/layout.tsx only checks
  // is_publisher(), which an author satisfies; this screen needs more.
  //
  // Fails closed: an RPC error yields data === null, which is falsy, which
  // forbids.
  const caller = await createServerClient()
  const { data: isAdmin } = await caller.rpc('is_admin')
  if (!isAdmin) return { ...empty, forbidden: true, unavailable: false }

  const supabase = adminClient()

  const { data: profiles, error } = await supabase
    .from('profiles')
    .select('id, display_name, role, status, signup_message, created_at, bureau_role, titre')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('listMembers failed:', error.message)
    return { ...empty, forbidden: false, unavailable: true }
  }

  const { emailById, error: usersError } = await listAllUserEmails(supabase)
  if (usersError) {
    // Silently discarding this would render every member with a blank
    // email while the page still looks healthy — the exact failure the
    // `unavailable` branch exists to catch, one level down.
    console.error('listMembers failed to read auth users:', usersError.message)
    return { ...empty, forbidden: false, unavailable: true }
  }

  const rows: MemberRow[] = (profiles ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    email: emailById.get(p.id) ?? '',
    role: p.role as MemberRow['role'],
    status: p.status as MemberStatus,
    signupMessage: p.signup_message,
    createdAt: p.created_at,
    bureauRole: p.bureau_role,
    titre: p.titre,
  }))

  return {
    pending: rows.filter((r) => r.status === 'pending'),
    members: rows.filter((r) => r.status !== 'pending'),
    forbidden: false,
    unavailable: false,
  }
}

/**
 * Just the pending count, for the nav badge. A separate function rather
 * than reusing listMembers() because a badge only needs a number, not the
 * applicants' names, emails and introductions.
 *
 * Gated the same way as listMembers, and for the same reason: this reaches
 * for the service-role client, so the is_admin() check belongs in this
 * function, beside it — not left to whichever caller happens to invoke it
 * first. Today's only caller (components/admin/AdminNav.tsx) already
 * checks is_admin() itself before calling this, but that is the caller's
 * business, not a substitute for this function's own gate; a second call
 * site added later without that same care would otherwise get the
 * privileged read with no check at all. Fails closed: an RPC error or a
 * falsy result returns 0, same as "no admin, no pending count".
 */
export async function countPending(): Promise<number> {
  const caller = await createServerClient()
  const { data: isAdmin } = await caller.rpc('is_admin')
  if (!isAdmin) return 0

  const supabase = adminClient()
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending')

  if (error) {
    console.error('countPending failed:', error.message)
    return 0
  }

  return count ?? 0
}
