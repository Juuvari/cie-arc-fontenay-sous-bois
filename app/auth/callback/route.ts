import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'
import { destinationFor, getAuthContext } from '@/lib/auth-status'

export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl
  const code = searchParams.get('code')

  const fail = (reason: string) =>
    NextResponse.redirect(`${origin}/connexion?erreur=${reason}`)

  if (!code) return fail('oauth')

  const supabase = await createServerClient()
  const { error } = await supabase.auth.exchangeCodeForSession(code)
  if (error) return fail('oauth')

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('oauth')

  const destination = destinationFor(await getAuthContext(supabase, user))

  return NextResponse.redirect(`${origin}${destination ?? '/'}`)
}
