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
    .select('id, display_name, role, status, signup_message, created_at')
    .order('created_at', { ascending: false })

  if (error) {
    console.error('listMembers failed:', error.message)
    return { ...empty, forbidden: false, unavailable: true }
  }

  // listUsers() paginates and defaults to 50 users per page. A single club
  // will not exceed that soon, but this silently truncates emails past the
  // first 50 members if it ever does.
  const { data: users } = await supabase.auth.admin.listUsers()
  const emailById = new Map(users?.users.map((u) => [u.id, u.email ?? '']) ?? [])

  const rows: MemberRow[] = (profiles ?? []).map((p) => ({
    id: p.id,
    displayName: p.display_name,
    email: emailById.get(p.id) ?? '',
    role: p.role as MemberRow['role'],
    status: p.status as MemberStatus,
    signupMessage: p.signup_message,
    createdAt: p.created_at,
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
 * than reusing listMembers() so the admin gate on the badge itself does
 * not depend on the current caller being an admin — every publisher sees
 * the shell that includes AdminNav, but only admins get the Membres link
 * at all, so this must be safe to call to decide *whether* to render that
 * link, before the page-level gate has anything to say. It still goes
 * through the service role, so it stays server-only and is only ever
 * called from app/admin/layout.tsx after is_publisher() has already
 * passed, and only used to size a badge, never to render member data.
 */
export async function countPending(): Promise<number> {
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
