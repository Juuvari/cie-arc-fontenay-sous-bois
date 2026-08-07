'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { buttonClasses } from '@/components/ui/Button'
import { createBrowserClient } from '@/lib/supabase/client'
import { signOut } from '@/app/(public)/connexion/actions'

type Account = { displayName: string; isPublisher: boolean }

/**
 * Upgrades the header's Connexion link to the signed-in state, in the
 * browser.
 *
 * Why not on the server: SiteHeader renders on every public page, and
 * reading the session there would make all of them dynamic — the MDX
 * content pages are statically prerendered today and would start
 * recompiling on every request. So the server always renders Connexion,
 * which is correct for signed-out visitors, for crawlers and with
 * JavaScript off, and this swaps it once the session is known.
 *
 * None of this is an authorisation check. /espace-membres and /admin
 * enforce access themselves; the worst case here is a member seeing
 * Connexion for a moment, or one wasted click.
 */
export function AccountControl() {
  const [account, setAccount] = useState<Account | null>(null)
  const [open, setOpen] = useState(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    const supabase = createBrowserClient()

    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser()
      if (!user || cancelled) return

      const [{ data: profile }, { data: isPublisher }] = await Promise.all([
        supabase.from('profiles').select('display_name').eq('id', user.id).maybeSingle(),
        supabase.rpc('is_publisher'),
      ])

      if (!cancelled) {
        setAccount({
          displayName: profile?.display_name ?? 'Mon compte',
          isPublisher: Boolean(isPublisher),
        })
      }
    }

    load()
    return () => {
      cancelled = true
    }
  }, [])

  // Escape closes and returns focus to the control that opened the menu;
  // a click outside closes it. Same behaviour as MobileMenu — this is a
  // click-activated menu, never a hover dropdown.
  useEffect(() => {
    if (!open) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape') return
      setOpen(false)
      buttonRef.current?.focus()
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return
      setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open])

  // Signed out, and the pre-hydration state. min-w keeps the nav from
  // jumping when the swap lands.
  if (!account) {
    return (
      <span className="inline-flex min-w-[9rem] justify-end">
        <Link href="/connexion" className={buttonClasses('outline-parchemin')}>
          Connexion
        </Link>
      </span>
    )
  }

  return (
    <span className="relative inline-flex min-w-[9rem] justify-end">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((wasOpen) => !wasOpen)}
        className={buttonClasses('outline-parchemin')}
      >
        {account.displayName}
      </button>

      {open && (
        <div
          ref={menuRef}
          className="absolute right-0 top-full z-10 mt-2 flex w-56 flex-col gap-2 rounded-sm border border-foret/20 bg-parchemin p-4 text-sm"
        >
          {/* Espace membres moved in here from the header. This is not an
              access-control change and never was one: /espace-membres
              enforces its own gate (see this file's header comment), so
              this only changes how the link is found. */}
          <Link href="/espace-membres" className="text-secondaire hover:text-sauge">
            Espace membres
          </Link>
          <Link href="/espace-membres/profil" className="text-secondaire hover:text-sauge">
            Mon profil
          </Link>
          {account.isPublisher && (
            <Link href="/admin/articles" className="text-secondaire hover:text-sauge">
              Administration
            </Link>
          )}
          <form action={signOut}>
            <button type="submit" className="text-secondaire hover:text-sauge">
              Déconnexion
            </button>
          </form>
        </div>
      )}
    </span>
  )
}
