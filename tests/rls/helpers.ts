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

export async function seedPosts() {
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
