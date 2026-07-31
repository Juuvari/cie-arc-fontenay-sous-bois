import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

export async function createPublisher(
  email: string,
  password: string,
): Promise<string> {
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
  const { error: roleError } = await admin
    .from('profiles')
    .update({ role: 'author' })
    .eq('id', data.user.id)
  if (roleError) throw roleError

  return data.user.id
}

export async function deletePublisher(id: string): Promise<void> {
  await admin.auth.admin.deleteUser(id)
}
