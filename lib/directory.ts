import { createServerClient } from '@/lib/supabase/server'

export type DirectoryEntry = {
  id: string
  displayName: string
  bureauRole: string | null
  titre: string | null
  email: string | null
  phone: string | null
}

/**
 * The whole directory, as the signed-in member is allowed to see it.
 *
 * There is no filtering here and there must never be any: list_directory()
 * nulls hidden fields in its own projection, so a hidden phone number is
 * absent from the payload rather than dropped before rendering. A privacy
 * decision made in application code is not made at all — a server action
 * is reachable without any page render.
 *
 * The caller's own session is used, never the service role. The function
 * checks is_approved_member() internally, so a pending or suspended caller
 * gets an empty list rather than an error.
 */
export async function listDirectory(): Promise<{
  entries: DirectoryEntry[]
  unavailable: boolean
}> {
  const supabase = await createServerClient()
  const { data, error } = await supabase.rpc('list_directory')

  if (error) {
    console.error('listDirectory failed:', error)
    // An outage must not look like a club with no members.
    return { entries: [], unavailable: true }
  }

  const entries = (data ?? []).map((row) => ({
    id: row.id,
    displayName: row.display_name,
    bureauRole: row.bureau_role,
    titre: row.titre,
    email: row.email,
    phone: row.phone,
  }))

  return { entries, unavailable: false }
}
