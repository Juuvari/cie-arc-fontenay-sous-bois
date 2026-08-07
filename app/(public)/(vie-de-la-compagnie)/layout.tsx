import type { ReactNode } from 'react'
import { GroupSubNav } from '@/components/layout/GroupSubNav'

/**
 * Wraps /actualites, /agenda and /galerie — and their detail pages — with
 * the group's sub-navigation. A route group's parentheses do not appear in
 * any URL, so nothing about the site's addresses changes.
 *
 * /espace-membres/agenda is deliberately outside this group: it lives under
 * the members' area's own navigation, and this strip's links lead back out
 * to the public calendar a member has just left.
 */
export default function VieDeLaCompagnieLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <GroupSubNav />
      {children}
    </>
  )
}
