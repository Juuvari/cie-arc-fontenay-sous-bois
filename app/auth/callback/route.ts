import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { destinationFor, getAuthContext } from '@/lib/auth-status'
import { RECOVERY_DESTINATION } from '@/lib/recovery'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code = searchParams.get('code')
  // Compared against a constant only, never used as a redirect target —
  // treating this query param as one would be an open redirect on a URL
  // that arrives by email.
  const isRecovery = searchParams.get('next') === RECOVERY_DESTINATION

  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/connexion?erreur=${reason}`)

  if (!code) return fail(isRecovery ? 'lien' : 'oauth')

  const supabase = await createServerClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) return fail(isRecovery ? 'lien' : 'oauth')

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail(isRecovery ? 'lien' : 'oauth')

  if (isRecovery) {
    // Bypasses destinationFor on purpose: a pending or suspended member
    // must still be able to reset their password. Resetting a password is
    // not access, and routing them through /compte/en-attente would strand
    // them.
    //
    // No cookie is set here. setNewPassword gates on this session's own
    // amr claim (method: 'recovery'), which is bound to the session itself
    // and expires with it — unlike a cookie, it cannot outlive the session
    // that earned it or be inherited by a later, unrelated session.
    return NextResponse.redirect(`${origin}${RECOVERY_DESTINATION}`)
  }

  const destination = destinationFor(await getAuthContext(supabase, user))

  return NextResponse.redirect(`${origin}${destination ?? '/'}`)
}
