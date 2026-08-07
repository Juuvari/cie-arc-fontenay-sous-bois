'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { NAV_ITEMS, isItemActive } from '@/lib/nav'
import { AccountControl } from './AccountControl'

export function MobileMenu() {
  const [open, setOpen] = useState(false)
  const pathname = usePathname()
  const toggleButtonRef = useRef<HTMLButtonElement>(null)
  const navRef = useRef<HTMLElement>(null)
  const firstLinkRef = useRef<HTMLAnchorElement>(null)
  // Whether the menu was actually open on the previous render, so the
  // focus-restoration effect below only fires on a genuine open -> closed
  // transition, not on mount.
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (!open) return

    // Move focus into the menu as soon as it opens, and trap Tab within
    // it — mirrors Lightbox's approach: cycle from the last focusable
    // element back to the first, and vice versa with Shift+Tab.
    firstLinkRef.current?.focus()

    function getFocusable(): HTMLElement[] {
      const nav = navRef.current
      if (!nav) return []
      return Array.from(
        nav.querySelectorAll<HTMLElement>('a[href], button:not([disabled])'),
      )
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
        return
      }

      if (event.key !== 'Tab') return

      const focusable = getFocusable()
      if (focusable.length === 0) return

      const first = focusable[0]
      const last = focusable[focusable.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    function onPointerDown(event: MouseEvent) {
      const target = event.target as Node
      if (
        navRef.current?.contains(target) ||
        toggleButtonRef.current?.contains(target)
      ) {
        return
      }
      setOpen(false)
    }

    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('mousedown', onPointerDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('mousedown', onPointerDown)
    }
  }, [open])

  // Restoring focus to the toggle button has to happen after the DOM
  // change that hides the menu has committed — calling .focus() inside
  // the click/keydown handler that also calls setOpen(false) is too
  // early, since the state update is batched and the handler runs before
  // the resulting render commits. Doing it here, in an effect keyed on
  // `open`, guarantees the commit has already happened by the time this
  // runs.
  useEffect(() => {
    if (open) {
      wasOpenRef.current = true
      return
    }
    if (!wasOpenRef.current) return
    wasOpenRef.current = false
    toggleButtonRef.current?.focus()
  }, [open])

  return (
    <div className="md:hidden">
      <button
        type="button"
        ref={toggleButtonRef}
        aria-expanded={open}
        aria-controls="menu-mobile"
        onClick={() => setOpen((value) => !value)}
        className="label-caps px-3 py-2 text-foret"
      >
        {open ? 'Fermer' : 'Menu'}
      </button>

      <nav
        id="menu-mobile"
        ref={navRef}
        aria-label="Navigation principale"
        hidden={!open}
        className="absolute inset-x-0 top-full z-20 border-t border-foret/15 bg-parchemin px-6 py-4"
      >
        <ul className="flex flex-col gap-4">
          {NAV_ITEMS.map((item, index) => {
            const active = isItemActive(pathname, item)
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  ref={index === 0 ? firstLinkRef : undefined}
                  onClick={() => setOpen(false)}
                  aria-current={active ? 'page' : undefined}
                  className={`label-caps border-b pb-0.5 text-foret ${
                    active ? 'border-laiton' : 'border-transparent'
                  }`}
                >
                  {item.label}
                </Link>
              </li>
            )
          })}
          <li>
            <AccountControl />
          </li>
        </ul>
      </nav>
    </div>
  )
}
