import { createClient } from '@supabase/supabase-js'

/**
 * Refuses to run against anything but a local Supabase instance. This file
 * creates and deletes real auth users with the service role key — if
 * production credentials ever end up in .env.local, that must not run
 * against a real user base.
 */
export function assertLocalSupabase() {
  const target = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  if (!/127\.0\.0\.1|localhost/.test(target)) {
    throw new Error(`seedPosts() refuses to run against a non-local Supabase: ${target}`)
  }
}

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

export async function createPublisher(
  email: string,
  password: string,
): Promise<string> {
  assertLocalSupabase()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'Testeur' },
  })
  if (error) throw error

  // handle_new_user() (0001_initial_schema.sql) always creates the profile
  // as 'member' — promotion to a publisher role is a deliberate, separate
  // step, never implicit. This fixture is named createPublisher, so it does
  // that step itself: the admin gate in app/admin/layout.tsx only lets
  // 'author'/'admin' profiles reach the admin shell.
  //
  // status also defaults to 'pending' (0004_member_accounts.sql) and
  // is_publisher() requires 'approved', so a real admin promotion sets both
  // atomically — this fixture does the same to represent an already-approved
  // publisher, not a pending signup.
  const { error: roleError } = await admin
    .from('profiles')
    .update({ role: 'author', status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', data.user.id)
  if (roleError) throw roleError

  return data.user.id
}

/**
 * An author whose access has been revoked. Used to prove the admin gate
 * itself enforces suspension (via is_publisher()), not just RLS writes
 * underneath it — see tests/e2e/auth.spec.ts.
 */
export async function createSuspendedAuthor(
  email: string,
  password: string,
): Promise<string> {
  assertLocalSupabase()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { display_name: 'Suspendu' },
  })
  if (error) throw error

  const { error: roleError } = await admin
    .from('profiles')
    .update({ role: 'author', status: 'suspended' })
    .eq('id', data.user.id)
  if (roleError) throw roleError

  return data.user.id
}

/**
 * An approved member with the default 'member' role — not a publisher.
 * Returns the auth user id; delete it with deletePublisher(), which does
 * not care about the role.
 */
export async function createApprovedMember(
  email: string,
  password: string,
  displayName: string,
): Promise<string> {
  assertLocalSupabase()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !data.user) throw error ?? new Error('création du membre de test impossible')

  const { error: profileError } = await admin
    .from('profiles')
    .update({
      status: 'approved',
      approved_at: new Date().toISOString(),
      display_name: displayName,
    })
    .eq('id', data.user.id)
  if (profileError) throw profileError

  return data.user.id
}

/**
 * A signed-up member still awaiting approval — status stays at its
 * 'pending' default from handle_new_user() (0001_initial_schema.sql), so
 * is_approved_member() (0004_member_accounts.sql) returns false for them,
 * the same as for a signed-out visitor. Used to prove that gate holds for
 * "signed in but not yet approved", not only for "not signed in at all" —
 * the exact shape of the leak cycle 1 shipped once: a pending member's
 * response body carrying data the screen only refused to show.
 */
export async function createPendingMember(email: string, password: string): Promise<string> {
  assertLocalSupabase()
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !data.user) throw error ?? new Error('création du membre en attente impossible')

  return data.user.id
}

export async function deletePublisher(id: string): Promise<void> {
  assertLocalSupabase()
  await admin.auth.admin.deleteUser(id)
}
