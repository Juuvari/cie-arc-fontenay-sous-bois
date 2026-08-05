import { NextResponse, type NextRequest } from 'next/server'
import { updateSession } from '@/lib/supabase/middleware'

export async function middleware(request: NextRequest) {
  const { response, user } = await updateSession(request)
  const { pathname } = request.nextUrl

  if (pathname.startsWith('/admin') && !user) {
    const url = request.nextUrl.clone()
    url.pathname = '/connexion'
    return NextResponse.redirect(url)
  }

  if (pathname === '/connexion' && user) {
    // Home, not /admin/articles: middleware only knows a session exists, not
    // whether this user is a publisher (that's a database call, in
    // app/admin/layout.tsx via is_publisher()). Sending every signed-in
    // visitor straight to /admin/articles would bounce approved members
    // into "Accès réservé" — worse than the stale-login-page papercut this
    // fixes. Publishers reach the admin from the header nav in one click.
    const url = request.nextUrl.clone()
    url.pathname = '/'
    return NextResponse.redirect(url)
  }

  return response
}

export const config = {
  matcher: ['/admin/:path*', '/compte/:path*', '/espace-membres/:path*', '/inscription/complement', '/connexion'],
}
