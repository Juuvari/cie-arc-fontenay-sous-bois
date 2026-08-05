import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY!

/** Bypasses RLS. Test seeding only — never used by application code. */
export function serviceClient(): SupabaseClient {
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/** Subject to RLS as an anonymous visitor. */
export function anonClient(): SupabaseClient {
  return createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
}

/**
 * Creates a real auth user with no publisher promotion (role stays the
 * 'member' default from handle_new_user), signs in as them, and returns a
 * client that carries their session — subject to RLS as an authenticated
 * non-publisher. Caller is responsible for cleanup via deleteUser().
 */
export async function createMemberClient(): Promise<{
  client: SupabaseClient
  userId: string
}> {
  assertLocalSupabase()
  const admin = serviceClient()
  const email = `membre-${crypto.randomUUID()}@example.test`
  const password = 'mot-de-passe-de-test-1234'

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !data.user) {
    throw error ?? new Error("échec de création de l'utilisateur de test")
  }

  const member = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error: signInError } = await member.auth.signInWithPassword({ email, password })
  if (signInError) {
    throw signInError
  }

  return { client: member, userId: data.user.id }
}

/** Cascades to the profiles row via the FK's on delete cascade. */
export async function deleteUser(userId: string) {
  assertLocalSupabase()
  await serviceClient().auth.admin.deleteUser(userId)
}

/**
 * Refuses to run against anything but a local Supabase instance. Guards
 * every path in this file that uses the service role to delete data or
 * create/delete auth users — if production credentials ever end up in
 * .env.local, this stops a test run from wiping real data instead of
 * silently trusting whatever URL is configured.
 */
export function assertLocalSupabase() {
  const target = process.env.NEXT_PUBLIC_SUPABASE_URL ?? ''
  if (!/127\.0\.0\.1|localhost/.test(target)) {
    throw new Error(`seedPosts() refuses to run against a non-local Supabase: ${target}`)
  }
}

/**
 * Creates an approved author. Publishers are the only writers of events, and
 * 0004 requires status = 'approved' for is_publisher(), so both columns must
 * be set — setting only `role` yields a caller that silently cannot write.
 */
export async function createPublisherClient(): Promise<{
  client: SupabaseClient
  userId: string
}> {
  const { client, userId } = await createMemberClient()
  await serviceClient()
    .from('profiles')
    .update({ role: 'author', status: 'approved', approved_at: new Date().toISOString() })
    .eq('id', userId)
  return { client, userId }
}

export async function seedPosts() {
  assertLocalSupabase()
  const admin = serviceClient()

  await admin.from('posts').delete().neq('id', '00000000-0000-0000-0000-000000000000')

  await admin.from('posts').insert([
    {
      slug: 'post-publie',
      title: 'Post publié',
      status: 'published',
      published_at: new Date(Date.now() - 3600_000).toISOString(),
    },
    {
      slug: 'post-brouillon',
      title: 'Post brouillon',
      status: 'draft',
    },
    {
      slug: 'post-programme',
      title: 'Post programmé',
      status: 'published',
      published_at: new Date(Date.now() + 86_400_000).toISOString(),
    },
  ])
}
