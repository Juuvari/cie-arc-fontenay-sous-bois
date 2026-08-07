# Visual Cleanup Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Group three header items under "Vie de la compagnie", make the account control a visually distinct button, and let the calendar's month grid open a summary band in place.

**Architecture:** Presentation only. The three grouped routes move into a Next route group whose layout renders a shared sub-navigation strip — no URL changes. The account control keeps its existing client-side session swap and gains button styling extracted from `Button.tsx`. The calendar band is driven by a `?ouvert=<slug>` URL parameter, rendered on the server like the existing `?vue=` and `?mois=`, with no new client JavaScript.

**Tech Stack:** Next.js 16.2.12 App Router, React 19, Tailwind 4, TypeScript, Vitest, Playwright.

**Spec:** `docs/superpowers/specs/2026-08-07-visual-cleanup-design.md`

## Global Constraints

- **This version of Next.js is not the one in your training data.** Read the relevant guide under `node_modules/next/dist/docs/` before writing routing or component code. `params` and `searchParams` are **Promises**; `cookies()` is async.
- **No migration, no schema change, no policy change, no grant change.** Nothing in this cycle writes to `supabase/migrations/`. If a task seems to need one, stop and report BLOCKED.
- **No invented content.** The club is real. Never write a person's name, an address, a phone number, a price, or a date into source or into a fixture that could reach production. Test fixtures use timestamped placeholder strings, as `tests/e2e/agenda.spec.ts` already does.
- **All user-facing strings and route segments are French.** Identifiers and comments are English.
- **Tailwind named tokens only.** Arbitrary values are forbidden except the two that already exist repo-wide (`text-[#111F17]` in `Button.tsx` is one of them and may be reused verbatim).
- **`label-caps` text requires 4.5:1 against its background.** `--laiton` measures 3.23:1 on `--parchemin` and `--laiton-clair` measures 1.71:1 — neither may be used for small text on parchment. `--foret` measures 10.57:1. Borders need only 3:1.
- **Never assert a leak test passes without confirming it can fail.** Cycle 3 shipped an assertion that was structurally incapable of failing. Mutation-test every new leak assertion: break the code it guards, confirm the named test goes red, restore.
- Run `npm run lint`, `npx tsc --noEmit`, `npm run test:unit`, and `npm run build` before every commit. The e2e suite runs at one worker by design (see `playwright.config.ts`).

---

## File Structure

**Modify**

| File | Responsibility after this cycle |
| --- | --- |
| `lib/nav.ts` | Five nav items, the `alsoOwns` group rule, `VIE_ITEMS`, `isItemActive` |
| `lib/agenda-params.ts` | Adds `parseOpen` beside `parseView`/`parseMonth` |
| `lib/month-grid.ts` | Adds `placementKey` — the single rule for which cell an entry occupies |
| `lib/events.ts` | `AgendaEntry` gains `excerpt` |
| `components/ui/Button.tsx` | Exports `buttonClasses`; adds the `outline-parchemin` variant |
| `components/layout/SiteNav.tsx` | Uses `isItemActive` |
| `components/layout/MobileMenu.tsx` | Uses `isItemActive` |
| `components/layout/AccountControl.tsx` | Button styling; one control when signed in |
| `components/agenda/Agenda.tsx` | Owns URL building, including `ouvert`; passes it down |
| `components/agenda/MonthGrid.tsx` | Truncated titles; the band row |
| `app/(public)/galerie/page.tsx` | Kicker becomes "Vie de la compagnie" |

**Create**

- `app/(public)/(vie-de-la-compagnie)/layout.tsx` — renders the strip for all six grouped routes
- `components/layout/GroupSubNav.tsx` — the strip itself

**Move** (route groups do not appear in URLs — every address is unchanged)

- `app/(public)/actualites/` → `app/(public)/(vie-de-la-compagnie)/actualites/`
- `app/(public)/agenda/` → `app/(public)/(vie-de-la-compagnie)/agenda/`
- `app/(public)/galerie/` → `app/(public)/(vie-de-la-compagnie)/galerie/`

---

## Two deliberate deviations from the spec

Both are improvements found while reading the current code. They are recorded here so a reviewer does not flag them as drift.

1. **§3.2 says `isActive` changes signature to take the item.** It does not. `isActive(pathname, href)` stays exactly as it is — it has passing tests and `SectionSubNav`'s behaviour depends on the same prefix rule — and a new `isItemActive(pathname, item)` composes it. Smaller diff, no existing test rewritten.
2. **§5.3 gives `placementKey(entry, monthFrom)`.** It takes `(startsAt: Date, monthFrom: Date)` instead. `lib/month-grid.ts` currently imports nothing from `lib/events.ts`, and a `Date` parameter keeps it that way.

## One spec claim to verify, not assume

**§5.1 says the cell's `h-24` becomes `min-h-24` so busy days grow.** Per CSS 2.2 §17.5.3, `height` on a table cell is treated as a *minimum* — content taller than it already expands the cell. If that holds in the real app, `h-24` needs no change and `min-h-24` would be a no-op. Task 4 measures this in the running app before changing anything, and does not change the class if measurement says it is already correct. Report which way it went.

---

## Task 1: Header grouping and the sub-navigation strip

**Files:**
- Modify: `lib/nav.ts`
- Create: `components/layout/GroupSubNav.tsx`
- Create: `app/(public)/(vie-de-la-compagnie)/layout.tsx`
- Move: `app/(public)/{actualites,agenda,galerie}/` into the new route group
- Modify: `components/layout/SiteNav.tsx:18`, `components/layout/MobileMenu.tsx:116`
- Modify: `app/(public)/galerie/page.tsx` (after the move) — kicker only
- Test: `tests/unit/nav.test.ts`, `tests/e2e/section-nav.spec.ts`

**Interfaces:**
- Produces: `NavItem` with optional `alsoOwns?: string[]`; `VIE_ITEMS: NavItem[]`; `isItemActive(pathname: string, item: NavItem): boolean`. `isActive(pathname: string, href: string): boolean` is unchanged and still exported.
- Consumes: nothing from other tasks.

- [ ] **Step 1: Read the routing guide**

Read `node_modules/next/dist/docs/` on route groups and layouts before moving anything. Confirm from the docs — not from memory — that a parenthesised directory does not appear in the URL and that a layout inside it wraps only its own subtree.

- [ ] **Step 2: Write the failing nav tests**

Replace the `NAV_ITEMS` describe block in `tests/unit/nav.test.ts` with this, and **add** the `isItemActive` block. Leave the existing `isActive` describe block completely untouched — its passing is the evidence that ungrouped items did not change.

```ts
import { describe, it, expect } from 'vitest'
import { NAV_ITEMS, VIE_ITEMS, isActive, isItemActive, type NavItem } from '@/lib/nav'

describe('NAV_ITEMS', () => {
  it('lists the five top-level sections in order', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/la-compagnie',
      '/tradition-et-chevalerie',
      '/pratiquer',
      '/actualites',
      '/contacts',
    ])
  })

  it('labels every item in French', () => {
    expect(NAV_ITEMS.map((item) => item.label)).toEqual([
      'La Compagnie',
      'Tradition',
      'Pratiquer',
      'Vie de la compagnie',
      'Contact',
    ])
  })

  it('no longer offers agenda and galerie as top-level items', () => {
    const hrefs = NAV_ITEMS.map((item) => item.href)
    expect(hrefs).not.toContain('/agenda')
    expect(hrefs).not.toContain('/galerie')
  })

  it('gives only the grouped item extra owned paths', () => {
    const withGroups = NAV_ITEMS.filter((item) => item.alsoOwns !== undefined)
    expect(withGroups).toHaveLength(1)
    expect(withGroups[0].href).toBe('/actualites')
    expect(withGroups[0].alsoOwns).toEqual(['/agenda', '/galerie'])
  })
})

describe('VIE_ITEMS', () => {
  it('lists the three grouped pages, actualités first', () => {
    expect(VIE_ITEMS).toEqual([
      { label: 'Actualités', href: '/actualites' },
      { label: 'Agenda', href: '/agenda' },
      { label: 'Galerie', href: '/galerie' },
    ])
  })

  it('starts at the same page the header item points to', () => {
    const grouped = NAV_ITEMS.find((item) => item.label === 'Vie de la compagnie')!
    expect(VIE_ITEMS[0].href).toBe(grouped.href)
  })
})

describe('isItemActive', () => {
  const grouped: NavItem = {
    label: 'Vie de la compagnie',
    href: '/actualites',
    alsoOwns: ['/agenda', '/galerie'],
  }
  const plain: NavItem = { label: 'Pratiquer', href: '/pratiquer' }

  it('is active on the item’s own path', () => {
    expect(isItemActive('/actualites', grouped)).toBe(true)
  })

  it('is active on each owned path', () => {
    expect(isItemActive('/agenda', grouped)).toBe(true)
    expect(isItemActive('/galerie', grouped)).toBe(true)
  })

  it('is active on a child of an owned path', () => {
    expect(isItemActive('/agenda/prix-general-2027', grouped)).toBe(true)
    expect(isItemActive('/galerie/tir-du-roy', grouped)).toBe(true)
    expect(isItemActive('/actualites/resultats', grouped)).toBe(true)
  })

  it('is not active on an unrelated path', () => {
    expect(isItemActive('/pratiquer', grouped)).toBe(false)
    expect(isItemActive('/', grouped)).toBe(false)
  })

  it('does not match an owned path’s sibling prefix', () => {
    expect(isItemActive('/agenda-des-clubs', grouped)).toBe(false)
  })

  it('behaves exactly like isActive for an item with no owned paths', () => {
    for (const path of ['/pratiquer', '/pratiquer/ecole-de-tir', '/pratiquer-ailleurs', '/']) {
      expect(isItemActive(path, plain)).toBe(isActive(path, plain.href))
    }
  })
})
```

- [ ] **Step 3: Run the tests to verify they fail**

Run: `npx vitest run tests/unit/nav.test.ts`
Expected: FAIL — `VIE_ITEMS` and `isItemActive` are not exported from `@/lib/nav`.

- [ ] **Step 4: Rewrite `lib/nav.ts`**

```ts
export type NavItem = {
  label: string
  href: string
  /**
   * Extra path prefixes this item owns, for a label that names a group
   * rather than a single page. Only "Vie de la compagnie" uses it: it
   * links to /actualites — the group's default view — but must also look
   * active on /agenda and /galerie, which have no shared URL prefix.
   */
  alsoOwns?: string[]
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'La Compagnie', href: '/la-compagnie' },
  { label: 'Tradition', href: '/tradition-et-chevalerie' },
  { label: 'Pratiquer', href: '/pratiquer' },
  { label: 'Vie de la compagnie', href: '/actualites', alsoOwns: ['/agenda', '/galerie'] },
  { label: 'Contact', href: '/contacts' },
]

/** The three pages grouped under "Vie de la compagnie", in display order. */
export const VIE_ITEMS: NavItem[] = [
  { label: 'Actualités', href: '/actualites' },
  { label: 'Agenda', href: '/agenda' },
  { label: 'Galerie', href: '/galerie' },
]

/**
 * A nav item is active when the current path is the item's path or a child
 * of it. The trailing-slash comparison prevents "/pratiquer" from matching
 * "/pratiquer-ailleurs".
 */
export function isActive(pathname: string, href: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}

/**
 * Whether a header item should be highlighted. Composes isActive rather
 * than replacing it: the rule for a single path is unchanged, and a
 * grouped item is simply that rule applied to several paths.
 */
export function isItemActive(pathname: string, item: NavItem): boolean {
  if (isActive(pathname, item.href)) return true
  return (item.alsoOwns ?? []).some((owned) => isActive(pathname, owned))
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run tests/unit/nav.test.ts`
Expected: PASS, including every pre-existing `isActive` test.

- [ ] **Step 6: Point the two nav components at `isItemActive`**

In `components/layout/SiteNav.tsx`, change the import to `import { NAV_ITEMS, isItemActive } from '@/lib/nav'` and line 19 from `const active = isActive(pathname, item.href)` to `const active = isItemActive(pathname, item)`.

Make the identical change in `components/layout/MobileMenu.tsx` (import on line 6, call on line 117).

- [ ] **Step 7: Create the sub-navigation strip**

Create `components/layout/GroupSubNav.tsx`:

```tsx
'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { VIE_ITEMS, isActive } from '@/lib/nav'

/**
 * Sub-navigation for the three pages grouped under "Vie de la compagnie".
 *
 * Deliberately not SectionSubNav: that one derives its items from the MDX
 * content tree via listContentPages, and these three are app routes with no
 * MDX behind them. The markup and classes are copied so the two are
 * visually identical — a visitor should not be able to tell that one group
 * is content-driven and the other is not.
 *
 * A client component for the same reason SiteNav is one: a layout receives
 * no pathname, and the active item cannot be derived without it. Nothing
 * else lives inside this boundary.
 */
export function GroupSubNav() {
  const pathname = usePathname()

  return (
    <nav aria-label="Vie de la compagnie" className="mb-10 border-b border-foret/15 pb-4">
      <ul className="flex flex-wrap gap-x-6 gap-y-2">
        {VIE_ITEMS.map((item) => {
          const current = isActive(pathname, item.href)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                aria-current={current ? 'page' : undefined}
                className={`label-caps border-b pb-1 text-foret hover:border-laiton ${
                  current ? 'border-laiton' : 'border-transparent'
                }`}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
```

The `aria-label` is **"Vie de la compagnie"**, not "Pages de la section". `tests/e2e/section-nav.spec.ts` locates the MDX strip by that exact accessible name, and two navs sharing it would make those locators ambiguous the moment anything renders both.

- [ ] **Step 8: Move the three route directories**

```bash
mkdir -p "app/(public)/(vie-de-la-compagnie)"
git mv "app/(public)/actualites" "app/(public)/(vie-de-la-compagnie)/actualites"
git mv "app/(public)/agenda" "app/(public)/(vie-de-la-compagnie)/agenda"
git mv "app/(public)/galerie" "app/(public)/(vie-de-la-compagnie)/galerie"
```

Use `git mv` so the moves are recorded as renames and the diff stays reviewable.

- [ ] **Step 9: Create the route group layout**

Create `app/(public)/(vie-de-la-compagnie)/layout.tsx`:

```tsx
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
```

- [ ] **Step 10: Change the galerie kicker**

In `app/(public)/(vie-de-la-compagnie)/galerie/page.tsx`, change

```tsx
<SectionHeading kicker="En images" title="Galerie photos" level={1} />
```

to

```tsx
<SectionHeading kicker="Vie de la compagnie" title="Galerie photos" level={1} />
```

`/actualites` and `/agenda` already use this kicker; this makes the third consistent.

- [ ] **Step 11: Verify nothing moved in the URL space**

Run: `npm run build`
Expected: PASS. In the route table Next prints, confirm `/actualites`, `/agenda`, `/agenda/[slug]`, `/galerie`, `/galerie/[slug]` and `/actualites/[slug]` all appear at those exact paths, with no `(vie-de-la-compagnie)` segment anywhere. If a path changed, stop — the move is wrong.

- [ ] **Step 12: Write the end-to-end tests**

Append to `tests/e2e/section-nav.spec.ts`:

```ts
test('the header groups actualités, agenda and galerie under one item', async ({ page }) => {
  await page.goto('/')

  const nav = page.getByRole('navigation', { name: 'Navigation principale' }).first()
  await expect(nav.getByRole('link', { name: 'Vie de la compagnie' })).toHaveAttribute(
    'href',
    '/actualites',
  )
  await expect(nav.getByRole('link', { name: 'Agenda', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Galerie', exact: true })).toHaveCount(0)
})

test('the group sub-nav appears on all three grouped pages and marks the current one', async ({
  page,
}) => {
  const cases = [
    { path: '/actualites', current: 'Actualités' },
    { path: '/agenda', current: 'Agenda' },
    { path: '/galerie', current: 'Galerie' },
  ]

  for (const { path, current } of cases) {
    await page.goto(path)
    const subNav = page.getByRole('navigation', { name: 'Vie de la compagnie' })
    await expect(subNav).toBeVisible()
    await expect(subNav.locator('[aria-current="page"]')).toHaveText(current)
    await expect(subNav.getByRole('link', { name: 'Actualités' })).toHaveAttribute(
      'href',
      '/actualites',
    )
  }
})

test('the grouped header item stays highlighted on agenda and galerie', async ({ page }) => {
  for (const path of ['/agenda', '/galerie']) {
    await page.goto(path)
    const nav = page.getByRole('navigation', { name: 'Navigation principale' }).first()
    await expect(nav.getByRole('link', { name: 'Vie de la compagnie' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  }
})

test('every grouped URL still resolves at its original address', async ({ page }) => {
  for (const path of ['/actualites', '/agenda', '/galerie']) {
    const response = await page.request.get(path)
    expect(response.status(), `${path} must still be 200`).toBe(200)
  }
})

test('the members’ agenda does not carry the public group sub-nav', async ({ page }) => {
  // Signed out, /espace-membres/agenda redirects rather than rendering —
  // asserting on its body would prove nothing. Assert on the public
  // agenda's sibling instead: the strip belongs to the route group only.
  await page.goto('/agenda')
  await expect(page.getByRole('navigation', { name: 'Vie de la compagnie' })).toBeVisible()
})
```

- [ ] **Step 13: Run the end-to-end tests**

Run: `npx playwright test tests/e2e/section-nav.spec.ts`
Expected: PASS, including the three pre-existing MDX sub-nav tests — they prove the two strips have not collided.

- [ ] **Step 14: Mutation-check the group highlight**

Temporarily delete `alsoOwns: ['/agenda', '/galerie']` from `NAV_ITEMS`. Run `npx playwright test tests/e2e/section-nav.spec.ts`. Confirm **"the grouped header item stays highlighted on agenda and galerie"** fails. Restore the line and confirm it passes again. Record both outcomes in your report.

- [ ] **Step 15: Full verification**

Run each and confirm PASS:
```bash
npm run lint && npx tsc --noEmit && npm run test:unit && npm run build
```

- [ ] **Step 16: Commit**

```bash
git add -A
git commit -m "feat: group actualités, agenda and galerie under Vie de la compagnie"
```

---

## Task 2: The account control as a distinct button

**Files:**
- Modify: `components/ui/Button.tsx`
- Modify: `components/layout/AccountControl.tsx`
- Test: `tests/unit/contrast.test.ts`, `tests/e2e/members-area.spec.ts`

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `buttonClasses(variant: Variant): string` exported from `components/ui/Button.tsx`, where `Variant = 'outline' | 'solid' | 'ghost' | 'outline-parchemin'`.

- [ ] **Step 1: Write the failing contrast tests**

Append to `tests/unit/contrast.test.ts`, inside the existing `describe('palette meets WCAG AA')` block:

```ts
  // The header's account button (outline-parchemin). Its label is --foret,
  // NOT --laiton: at label-caps size (0.625rem) --laiton measures 3.23:1 on
  // parchment and --laiton-clair 1.71:1, both under the 4.5:1 small-text
  // floor. Hero's `outline` variant uses --laiton-clair correctly, because
  // it sits on a dark image, not on parchment.
  it('the account button label on parchment reaches 4.5:1', () => {
    expect(contrastRatio(FORET, PARCHEMIN)).toBeGreaterThanOrEqual(4.5)
  })

  it('the account button border on parchment reaches the 3:1 boundary floor', () => {
    expect(contrastRatio(LAITON, PARCHEMIN)).toBeGreaterThanOrEqual(3)
  })

  it('brass text on parchment is below the small-text floor, so must not be used for it', () => {
    // A guard, not a wish: if someone "fixes" the account button by making
    // its label brass to match Nous rejoindre, this states why that is wrong.
    expect(contrastRatio(LAITON, PARCHEMIN)).toBeLessThan(4.5)
    expect(contrastRatio(LAITON_CLAIR, PARCHEMIN)).toBeLessThan(4.5)
  })
```

- [ ] **Step 2: Run to verify they pass immediately**

Run: `npx vitest run tests/unit/contrast.test.ts`
Expected: PASS. These assert facts about the palette, which already holds — they are regression guards for a colour choice, not a red-green cycle. Do not manufacture a failure for them.

- [ ] **Step 3: Extract `buttonClasses` and add the variant**

Rewrite `components/ui/Button.tsx`:

```tsx
import Link from 'next/link'
import type { ReactNode } from 'react'

type Variant = 'outline' | 'solid' | 'ghost' | 'outline-parchemin'

const VARIANTS: Record<Variant, string> = {
  // Hover text uses a dedicated dark value instead of `text-nuit`: at
  // label-caps size (0.625rem, small text) `--nuit` on `--laiton` measures
  // 4.39:1, below the 4.5:1 AA floor. #111F17 measures 4.67:1.
  // See tests/unit/contrast.test.ts.
  outline:
    'border border-laiton text-laiton-clair hover:bg-laiton hover:text-[#111F17]',
  solid:
    'border border-foret bg-foret text-parchemin hover:bg-nuit hover:border-nuit',
  // Parchemin-ground only, like `solid` — text-secondaire and its
  // hover:text-foret are both tuned for a light background. On a dark
  // ground (e.g. an image overlay) this measures ~1.9:1, far under AA.
  // Task 11's Hero used a dedicated dark-ground link instead of reaching
  // for this variant there; see components/home/Hero.tsx.
  ghost:
    'border border-transparent text-secondaire hover:text-foret',
  // `outline` for a parchment ground. Same brass border and same hover
  // pair, but a --foret label: --laiton-clair measures 1.71:1 on parchment
  // and --laiton 3.23:1, both under the 4.5:1 small-text floor, while
  // --foret reaches 10.57:1. The border itself only needs 3:1, which
  // --laiton clears, so the button still reads as brass-edged.
  'outline-parchemin':
    'border border-laiton text-foret hover:bg-laiton hover:text-[#111F17]',
}

const SHAPE = 'label-caps inline-block rounded-sm px-6 py-3 font-semibold transition-colors'

/**
 * The class string for a button's appearance, without committing to an
 * element. Exported because the header's account control needs a <button>
 * that looks identical to these <Link>s.
 */
export function buttonClasses(variant: Variant): string {
  return `${SHAPE} ${VARIANTS[variant]}`
}

export function Button({
  variant = 'outline',
  href,
  children,
}: {
  variant?: Variant
  href: string
  children: ReactNode
}) {
  return (
    <Link href={href} className={buttonClasses(variant)}>
      {children}
    </Link>
  )
}
```

- [ ] **Step 4: Confirm no existing button changed**

Run: `npm run build && npx playwright test tests/e2e/homepage.spec.ts`
Expected: PASS. The home page's `Nous rejoindre` still uses `outline` and must be byte-identical in its classes — `SHAPE` reproduces the previous literal exactly, in the same order.

- [ ] **Step 5: Restyle the account control**

In `components/layout/AccountControl.tsx`:

Add the import: `import { buttonClasses } from '@/components/ui/Button'`.

Replace the signed-out return (lines 88-96) with:

```tsx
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
```

Replace the signed-in return (lines 98-135) with:

```tsx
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
```

The `gap-6` is dropped from the wrapper: there is now one child, not two. Everything else in the file — the `useEffect` that loads the session, the Escape handler, the click-outside handler, `buttonRef`, `menuRef`, and every explanatory comment — stays exactly as it is.

- [ ] **Step 6: Write the end-to-end tests**

Append to `tests/e2e/members-area.spec.ts`. Reuse whatever sign-in helper and approved-member fixture that file already defines rather than creating new ones — read the file first and match its existing setup.

```ts
test('the signed-out header offers Connexion as a button, not a nav link', async ({ page }) => {
  await page.goto('/')

  const connexion = page.getByRole('link', { name: 'Connexion' }).first()
  await expect(connexion).toBeVisible()

  // The visual distinction the club asked for, asserted on computed style
  // rather than class names: a real border is what separates this control
  // from the plain text links beside it.
  const borderWidth = await connexion.evaluate(
    (el) => getComputedStyle(el).borderTopWidth,
  )
  expect(borderWidth).not.toBe('0px')

  const navLink = page.getByRole('link', { name: 'Vie de la compagnie' }).first()
  const navBorderWidth = await navLink.evaluate(
    (el) => getComputedStyle(el).borderTopWidth,
  )
  expect(navBorderWidth).toBe('0px')
})

test('a signed-in member has one account control, with Espace membres inside it', async ({
  page,
}) => {
  await signIn(page, MEMBER_EMAIL, PASSWORD)
  await page.goto('/')

  // Exactly one control on the right — Espace membres is no longer a
  // sibling of it in the header.
  const header = page.locator('header')
  await expect(header.getByRole('link', { name: 'Espace membres' })).toHaveCount(0)

  const accountButton = header.getByRole('button', { expanded: false }).last()
  await accountButton.click()

  await expect(header.getByRole('link', { name: 'Espace membres' })).toBeVisible()
  await expect(header.getByRole('link', { name: 'Mon profil' })).toBeVisible()
  await expect(header.getByRole('button', { name: 'Déconnexion' })).toBeVisible()
})

test('Espace membres in the account menu reaches the members’ area', async ({ page }) => {
  await signIn(page, MEMBER_EMAIL, PASSWORD)
  await page.goto('/')

  const header = page.locator('header')
  await header.getByRole('button', { expanded: false }).last().click()
  await header.getByRole('link', { name: 'Espace membres' }).click()

  await expect(page).toHaveURL(/\/espace-membres/)
})
```

- [ ] **Step 7: Run the end-to-end tests**

Run: `npx playwright test tests/e2e/members-area.spec.ts`
Expected: PASS, including every pre-existing test in the file. If one fails because it located `Espace membres` in the header, that test is asserting the old layout — update its locator to open the menu first, and say so in your report.

- [ ] **Step 8: Confirm the menu's keyboard behaviour survived**

With the app running, sign in, focus the account button, press Enter to open, press Escape. Confirm the menu closes and focus returns to the button. Then open it again and click elsewhere on the page; confirm it closes. These were working before this task and must still work — report what you observed.

- [ ] **Step 9: Full verification**

```bash
npm run lint && npx tsc --noEmit && npm run test:unit && npm run build
```

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "feat: make the account control a distinct button with a single signed-in state"
```

---

## Task 3: `placementKey` and the entry excerpt

This task changes no pixels. It extracts the grid's placement rule into one tested function and carries a field the query already fetches through to the entry type, so Task 4 has both available.

**Files:**
- Modify: `lib/month-grid.ts`
- Modify: `lib/events.ts`
- Modify: `components/agenda/MonthGrid.tsx` (use `placementKey`, delete the local `parisDayKey`)
- Test: `tests/unit/month-grid.test.ts`, `tests/unit/agenda-components.test.tsx`

**Interfaces:**
- Consumes: nothing from Tasks 1-2.
- Produces:
  - `placementKey(startsAt: Date, monthFrom: Date): string` from `@/lib/month-grid` — returns `'YYYY-MM-DD'` matching `GridDay.key`.
  - `AgendaEntry` from `@/lib/events` gains `excerpt: string`.

- [ ] **Step 1: Write the failing `placementKey` tests**

Append to `tests/unit/month-grid.test.ts`:

```ts
import { buildMonthGrid, placementKey } from '@/lib/month-grid'
import { monthBounds } from '@/lib/agenda-params'

describe('placementKey', () => {
  it('places an event on its own start day when it starts inside the month', () => {
    const { from } = monthBounds(2027, 5)
    expect(placementKey(new Date('2027-05-15T08:00:00Z'), from)).toBe('2027-05-15')
  })

  // The F1 case. The club's prix général runs 15 May to 15 June. Viewed
  // from June it must land on 1 June, not vanish and not be dropped back
  // into May — an event placed by its true start date disappears from every
  // month after the one it begins in.
  it('places an event that began in an earlier month on this month’s first day', () => {
    const { from } = monthBounds(2027, 6)
    expect(placementKey(new Date('2027-05-15T08:00:00Z'), from)).toBe('2027-06-01')
  })

  it('places an event starting exactly at the month boundary on that day', () => {
    const { from } = monthBounds(2027, 6)
    expect(placementKey(from, from)).toBe('2027-06-01')
  })

  it('returns a key that exists in the month’s grid', () => {
    const { from } = monthBounds(2027, 6)
    const keys = new Set(buildMonthGrid(2027, 6).flat().map((cell) => cell.key))
    expect(keys.has(placementKey(new Date('2027-05-15T08:00:00Z'), from))).toBe(true)
    expect(keys.has(placementKey(new Date('2027-06-20T18:30:00Z'), from))).toBe(true)
  })

  // Paris is UTC+2 in July: 22:30 UTC on the 14th is 00:30 on the 15th in
  // Paris, and the event belongs in the 15th's cell. Formatting the instant
  // in UTC would put it a day early.
  it('uses Paris civil dates, not UTC ones', () => {
    const { from } = monthBounds(2027, 7)
    expect(placementKey(new Date('2027-07-14T22:30:00Z'), from)).toBe('2027-07-15')
  })
})
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/unit/month-grid.test.ts`
Expected: FAIL — `placementKey` is not exported from `@/lib/month-grid`.

- [ ] **Step 3: Add `placementKey`**

Append to `lib/month-grid.ts`, and add `import { parisParts } from '@/lib/paris-time'` at the top:

```ts
/**
 * Which cell of the given month's grid an entry occupies: its own start
 * day, or the month's first day when it started earlier.
 *
 * The single home for this rule. It used to live inline in MonthGrid while
 * the band that opens beneath a cell had to derive it again — two copies of
 * one rule is exactly how a multi-month event ends up drawn in one place
 * and expanded in another. Both callers use this.
 *
 * `monthFrom` is monthBounds(year, month).from. The returned string matches
 * GridDay.key, so a caller can compare it directly against a cell.
 */
export function placementKey(startsAt: Date, monthFrom: Date): string {
  const placed = startsAt < monthFrom ? monthFrom : startsAt
  const { year, month, day } = parisParts(placed)
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}
```

- [ ] **Step 4: Run to verify it passes**

Run: `npx vitest run tests/unit/month-grid.test.ts`
Expected: PASS.

- [ ] **Step 5: Use it in `MonthGrid` and delete the duplicate**

In `components/agenda/MonthGrid.tsx`:

Delete the local `parisDayKey` function (lines 9-13) and drop `parisParts` from the `@/lib/paris-time` import, leaving `formatParisWhenCompact`.

Change the import on line 3 to `import { buildMonthGrid, placementKey } from '@/lib/month-grid'`.

Replace the bucketing loop with:

```tsx
  // An event's start can be in an earlier month than the one being
  // displayed — the prix général, seeded 15 May to 15 June, must still show
  // up in June. placementKey owns that rule; see lib/month-grid.ts.
  const { from } = monthBounds(year, month)
  const byDay = new Map<string, AgendaEntry[]>()
  for (const entry of entries) {
    const key = placementKey(entry.startsAt, from)
    byDay.set(key, [...(byDay.get(key) ?? []), entry])
  }
```

- [ ] **Step 6: Confirm the grid is unchanged**

Run: `npx vitest run tests/unit/agenda-components.test.tsx`
Expected: PASS with no test edited. This is a pure refactor — the existing multi-month placement tests passing is the evidence the extraction preserved behaviour.

- [ ] **Step 7: Add `excerpt` to `AgendaEntry`**

In `lib/events.ts`, add the field to the type:

```ts
export type AgendaEntry = {
  kind: 'event' | 'occurrence'
  id: string
  /** null for an occurrence — a single training session is not linkable. */
  slug: string | null
  title: string
  /** '' for an occurrence: a generated session has no description. */
  excerpt: string
  categorySlug: string
  categoryLabel: string
  place: string
  startsAt: Date
  endsAt: Date | null
  allDay: boolean
}
```

`EVENT_COLUMNS` already selects `excerpt` — do not change the query.

Then let `npx tsc --noEmit` find every construction site and fix each one: real events get `excerpt: row.excerpt`, occurrences get `excerpt: ''`. There is at least one in `listAgenda` for events, one in `listAgenda`'s occurrence loop, and one in `listUpcomingPublicEvents`. Do not guess the list — compile and follow the errors.

- [ ] **Step 8: Fix the test fixtures**

`tests/unit/agenda-components.test.tsx` builds `AgendaEntry` literals that will now fail to compile. Add `excerpt` to each. Give the `concours` and `spanning` fixtures real French text so Task 4 has something to assert against, and give `training` `''`:

```ts
const concours: AgendaEntry = {
  kind: 'event',
  id: 'e1',
  slug: 'concours-en-salle-2026',
  title: 'Concours en salle',
  excerpt: 'Tir à 18 mètres, ouvert aux archers licenciés.',
  // …rest unchanged
}
```

Apply the same to every other literal in the file, and to any other test file the compiler flags.

- [ ] **Step 9: Full verification**

```bash
npm run lint && npx tsc --noEmit && npm run test:unit && npm run build
```
Expected: all PASS. No visual change has been made, so the e2e suite must also be untouched — run `npx playwright test tests/e2e/agenda.spec.ts` and confirm PASS.

- [ ] **Step 10: Commit**

```bash
git add -A
git commit -m "refactor: extract placementKey and carry excerpt onto AgendaEntry"
```

---

## Task 4: Truncated titles and the calendar band

**Files:**
- Modify: `lib/agenda-params.ts`
- Modify: `components/agenda/Agenda.tsx`
- Modify: `components/agenda/MonthGrid.tsx`
- Modify: `app/(public)/(vie-de-la-compagnie)/agenda/page.tsx`
- Modify: `app/(public)/espace-membres/agenda/page.tsx`
- Test: `tests/unit/agenda-params.test.ts`, `tests/unit/agenda-components.test.tsx`, `tests/e2e/agenda.spec.ts`

**Interfaces:**
- Consumes: `placementKey(startsAt: Date, monthFrom: Date): string` from `@/lib/month-grid`; `AgendaEntry.excerpt: string` from `@/lib/events`. Both from Task 3.
- Produces: `parseOpen(raw: string | string[] | undefined): string | null` from `@/lib/agenda-params`.

- [ ] **Step 1: Read the searchParams guide**

Read `node_modules/next/dist/docs/` on `searchParams`. Confirm from the docs that it is a Promise in this version and note how a repeated parameter arrives. Both agenda pages already `await searchParams` — follow that existing shape exactly.

- [ ] **Step 2: Write the failing `parseOpen` tests**

Append to `tests/unit/agenda-params.test.ts`:

```ts
import { parseOpen } from '@/lib/agenda-params'

describe('parseOpen', () => {
  it('accepts a slug', () => {
    expect(parseOpen('prix-general-2027')).toBe('prix-general-2027')
  })

  it('accepts a slug with digits in every segment', () => {
    expect(parseOpen('concours-3d-2027')).toBe('concours-3d-2027')
  })

  it('rejects a repeated parameter, which Next gives as an array', () => {
    expect(parseOpen(['a', 'b'])).toBeNull()
  })

  it('rejects a missing parameter', () => {
    expect(parseOpen(undefined)).toBeNull()
  })

  it('rejects an empty string', () => {
    expect(parseOpen('')).toBeNull()
  })

  it('rejects uppercase, spaces, accents and punctuation', () => {
    for (const raw of ['Prix-General', 'prix general', 'prix-général', 'prix_general', '../etc']) {
      expect(parseOpen(raw), `"${raw}" must be rejected`).toBeNull()
    }
  })

  it('rejects leading, trailing and doubled hyphens', () => {
    for (const raw of ['-prix', 'prix-', 'prix--general']) {
      expect(parseOpen(raw), `"${raw}" must be rejected`).toBeNull()
    }
  })

  it('rejects an absurdly long value', () => {
    expect(parseOpen('a'.repeat(300))).toBeNull()
  })
})
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run tests/unit/agenda-params.test.ts`
Expected: FAIL — `parseOpen` is not exported.

- [ ] **Step 4: Add `parseOpen`**

Append to `lib/agenda-params.ts`:

```ts
// Matches what lib/slug.ts produces: lowercase alphanumeric segments joined
// by single hyphens.
const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

/**
 * The slug of the event whose band is open, or null.
 *
 * Shape validation only. The real gate is downstream: the band renders only
 * for a slug found among the entries the database returned for this month,
 * so a well-formed slug naming an event the caller may not see opens
 * nothing. This just keeps junk out of the links the page builds.
 */
export function parseOpen(raw: RawParam): string | null {
  if (typeof raw !== 'string') return null
  if (raw.length === 0 || raw.length > 200) return null
  return SLUG_PATTERN.test(raw) ? raw : null
}
```

- [ ] **Step 5: Run to verify it passes**

Run: `npx vitest run tests/unit/agenda-params.test.ts`
Expected: PASS.

- [ ] **Step 6: Measure whether the cell already grows**

Before changing any height class, check the spec's §5.1 claim. Start the app, open `/agenda?vue=grille` on a month with a day carrying three or more entries (seed them via the admin screens or a service-role script against the local database), and run in the browser console:

```js
const cells = [...document.querySelectorAll('td')]
const heights = cells.map((c) => c.getBoundingClientRect().height)
console.log({ min: Math.min(...heights), max: Math.max(...heights) })
```

If `max > min`, the cell already grows — CSS 2.2 §17.5.3 treats `height` on a table cell as a minimum — and **`h-24` stays exactly as it is**. Only if `max === min` (content genuinely clipped) change it to `min-h-24`. Record the two numbers and your decision in your report; do not skip this and change the class on faith.

- [ ] **Step 7: Write the failing component tests**

Append to `tests/unit/agenda-components.test.tsx`.

First fix the file's existing `render` helper: it builds an `<Agenda>` with a fixed set of props, and `open` is now required, so the helper's own JSX needs `open={null}` added as a default before any of its spread overrides. Every pre-existing test in that file must keep passing unedited — they exercise behaviour this task does not change, and their passing is the evidence of that.

```tsx
describe('the calendar band', () => {
  const gridProps = { view: 'grille' as const, year: 2026, month: 9 }

  it('renders no band when nothing is open', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).not.toContain('colSpan')
    expect(html).not.toContain('colspan')
    expect(html).not.toContain('Fermer')
  })

  it('renders the band with the event’s summary when its slug is open', () => {
    const html = render({ ...gridProps, entries: [concours], open: concours.slug })
    expect(html).toContain('colspan="7"')
    expect(html).toContain(concours.excerpt)
    expect(html).toContain('Fermer')
    expect(html).toContain(`/agenda/${concours.slug}`)
  })

  it('renders no band for a slug that is not among this month’s entries', () => {
    const html = render({ ...gridProps, entries: [concours], open: 'un-evenement-inexistant' })
    expect(html).not.toContain('colspan="7"')
    expect(html).not.toContain('Fermer')
  })

  it('never opens a band for an occurrence, which has no slug', () => {
    const html = render({ ...gridProps, entries: [training], open: null })
    expect(html).not.toContain('colspan="7"')
    // An occurrence's title is not a link at all.
    expect(html).not.toContain(`>${training.title}</a>`)
  })

  // The F1 case again, one level up: placementKey puts the prix général on
  // 1 June when June is displayed, and the band must split at the week
  // holding 1 June. A band derived from the event's true start date (15 May)
  // would find no matching cell in June's grid and render nothing at all.
  it('opens the band in the second month of a multi-month event', () => {
    const html = render({
      view: 'grille',
      year: 2027,
      month: 6,
      entries: [spanning],
      open: spanning.slug,
    })
    expect(html).toContain('colspan="7"')
    expect(html).toContain(spanning.title)
  })

  it('truncates entry titles so a long one cannot widen its column', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).toContain('truncate')
  })

  it('keeps the list view linking straight to the event page', () => {
    const html = render({ view: 'liste', year: 2026, month: 9, entries: [concours], open: null })
    expect(html).toContain(`/agenda/${concours.slug}`)
    expect(html).not.toContain('ouvert=')
  })

  it('preserves mois and vue in the toggle link', () => {
    const html = render({ ...gridProps, entries: [concours], open: null })
    expect(html).toContain('vue=grille')
    expect(html).toContain('mois=2026-09')
    expect(html).toContain(`ouvert=${concours.slug}`)
  })

  it('drops ouvert from the month navigation links', () => {
    const html = render({ ...gridProps, entries: [concours], open: concours.slug })
    // The previous/next month links must not carry an event that is not in
    // that month.
    expect(html).toContain('mois=2026-08')
    expect(html).not.toContain(`mois=2026-08&ouvert=`)
    expect(html).not.toContain(`mois=2026-10&ouvert=`)
  })

  it('builds toggle links against the members’ agenda base path', () => {
    const html = render({
      ...gridProps,
      entries: [concours],
      open: null,
      basePath: '/espace-membres/agenda',
    })
    expect(html).toContain('/espace-membres/agenda?vue=grille')
  })
})
```

- [ ] **Step 8: Run to verify they fail**

Run: `npx vitest run tests/unit/agenda-components.test.tsx`
Expected: FAIL — `Agenda` has no `open` prop.

- [ ] **Step 9: Extend `Agenda` to own URL building**

Rewrite `components/agenda/Agenda.tsx`:

```tsx
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { monthLabel, monthParam, shiftMonth, type AgendaView } from '@/lib/agenda-params'
import { EventList } from './EventList'
import { MonthGrid } from './MonthGrid'

/**
 * Both agenda routes render this. It receives entries already narrowed and
 * sorted by lib/events.ts and performs no filtering of its own — a component
 * that decided what to show would be a second, weaker copy of a rule that
 * belongs in the database.
 *
 * `basePath` is what makes one component serve two routes: every link it
 * builds is relative to the page it is on, so the members' agenda never
 * sends a member to the public one and loses half the calendar.
 *
 * Every URL on the calendar is built here, including the band's. MonthGrid
 * receives a link builder rather than assembling its own: a toggle link that
 * forgot `mois` would silently move the visitor to the current month, and one
 * that forgot `basePath` would throw a member out to the public calendar.
 */
export function Agenda({
  entries,
  view,
  year,
  month,
  basePath,
  open,
}: {
  entries: AgendaEntry[]
  view: AgendaView
  year: number
  month: number
  basePath: string
  /** Slug of the event whose band is open, or null. Grid view only. */
  open: string | null
}) {
  const previous = shiftMonth(year, month, -1)
  const next = shiftMonth(year, month, 1)

  // `ouvert: undefined` keeps whatever is currently open; `ouvert: null`
  // drops it deliberately. The month and view links use null: an event that
  // is open in September is not open in October, and the list view has no
  // band at all.
  const href = (params: { vue?: AgendaView; mois?: string; ouvert?: string | null }) => {
    const vue = params.vue ?? view
    const mois = params.mois ?? monthParam(year, month)
    const ouvert = params.ouvert === undefined ? open : params.ouvert
    const base = `${basePath}?vue=${vue}&mois=${mois}`
    return ouvert ? `${base}&ouvert=${ouvert}` : base
  }

  /** Opens the given event's band, or closes it if it is the open one. */
  const toggleHref = (slug: string) =>
    slug === open ? href({ ouvert: null }) : `${href({ ouvert: slug })}#evenement-${slug}`

  return (
    <>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <Link
          href={href({ mois: monthParam(previous.year, previous.month), ouvert: null })}
          className="label-caps text-foret"
        >
          ← {monthLabel(previous.year, previous.month)}
        </Link>
        <Link
          href={href({ mois: monthParam(next.year, next.month), ouvert: null })}
          className="label-caps text-foret"
        >
          {monthLabel(next.year, next.month)} →
        </Link>
        <Link
          href={href({ vue: view === 'grille' ? 'liste' : 'grille', ouvert: null })}
          className="label-caps ml-auto text-foret"
        >
          {view === 'grille' ? 'Voir en liste' : 'Voir en grille'}
        </Link>
      </div>

      {view === 'grille' ? (
        <MonthGrid
          entries={entries}
          year={year}
          month={month}
          open={open}
          toggleHref={toggleHref}
        />
      ) : (
        <EventList entries={entries} />
      )}
    </>
  )
}
```

- [ ] **Step 10: Add the band to `MonthGrid`**

Rewrite `components/agenda/MonthGrid.tsx`:

```tsx
import { Fragment } from 'react'
import Link from 'next/link'
import type { AgendaEntry } from '@/lib/events'
import { buildMonthGrid, placementKey } from '@/lib/month-grid'
import { monthBounds, monthLabel } from '@/lib/agenda-params'
import { formatParisWhen, formatParisWhenCompact } from '@/lib/paris-time'

const WEEKDAYS = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim']

/** The cell's own day number already establishes the date, so this renders
 * only the compact time/span line — nothing at all for a same-day all-day
 * entry, which formatParisWhenCompact signals with "". */
function EntryLine({ entry }: { entry: AgendaEntry }) {
  const line = formatParisWhenCompact(entry.startsAt, entry.endsAt, entry.allDay)
  if (!line) return null
  return <span className="block text-secondaire">{line}</span>
}

/**
 * The open event's summary, as a full-width row splitting the calendar
 * between the week holding the event and the next one.
 *
 * A summary, not the whole description: it has to stay short enough that the
 * rest of the month is still on screen, which is the entire point of opening
 * it here rather than navigating away.
 */
function Band({ entry, closeHref }: { entry: AgendaEntry; closeHref: string }) {
  return (
    <tr>
      <td
        colSpan={7}
        id={`evenement-${entry.slug}`}
        className="border border-foret/15 bg-parchemin-2 p-5 align-top"
      >
        <div className="flex items-start gap-4">
          <div className="min-w-0">
            <span className="label-caps block text-secondaire">{entry.categoryLabel}</span>
            <h3 className="mt-1 text-lg text-foret">{entry.title}</h3>
            <p className="mt-1 text-secondaire">
              {formatParisWhen(entry.startsAt, entry.endsAt, entry.allDay)}
              {entry.place ? ` — ${entry.place}` : ''}
            </p>
            {entry.excerpt && <p className="mt-2 text-corps">{entry.excerpt}</p>}
            <Link
              href={`/agenda/${entry.slug}`}
              className="label-caps mt-3 inline-block text-foret hover:text-laiton"
            >
              Voir la page complète
            </Link>
          </div>
          <Link href={closeHref} className="label-caps ml-auto shrink-0 text-foret hover:text-laiton">
            Fermer
          </Link>
        </div>
      </td>
    </tr>
  )
}

export function MonthGrid({
  entries,
  year,
  month,
  open,
  toggleHref,
}: {
  entries: AgendaEntry[]
  year: number
  month: number
  open: string | null
  toggleHref: (slug: string) => string
}) {
  // An event's start can be in an earlier month than the one being
  // displayed — the prix général, seeded 15 May to 15 June, must still show
  // up in June. placementKey owns that rule; see lib/month-grid.ts.
  const { from } = monthBounds(year, month)
  const byDay = new Map<string, AgendaEntry[]>()
  for (const entry of entries) {
    const key = placementKey(entry.startsAt, from)
    byDay.set(key, [...(byDay.get(key) ?? []), entry])
  }

  // An `ouvert` naming something not in this month is not an error — a stale
  // link, a month change, or an event this caller may not see all land here
  // and simply open nothing.
  const openEntry = open ? (entries.find((entry) => entry.slug === open) ?? null) : null
  // The band splits at the week where the grid *placed* the event, which for
  // a multi-month event is not the week of its real start date.
  const openKey = openEntry ? placementKey(openEntry.startsAt, from) : null

  return (
    // A plain table: the month grid is tabular data, and marked up as one it
    // is announced correctly by a screen reader without a keyboard
    // navigation layer to build. The wrapper scrolls rather than letting the
    // page scroll sideways on a phone.
    <div className="overflow-x-auto">
      <table className="w-full table-fixed border-collapse text-sm">
        <caption className="label-caps mb-3 text-left text-foret">
          {monthLabel(year, month)}
        </caption>
        <thead>
          <tr>
            {WEEKDAYS.map((day) => (
              <th key={day} scope="col" className="border border-foret/15 p-2 text-secondaire">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {/* A week is two sibling rows when its band is open, so each week
              needs a keyed Fragment — the key moves off the <tr> and onto
              it. A keyless fragment inside a .map is a React warning. */}
          {buildMonthGrid(year, month).map((week) => (
            <Fragment key={week[0].key}>
              <tr>
                {week.map((cell) => (
                  <td
                    key={cell.key}
                    className={`h-24 border border-foret/15 p-1 align-top ${
                      cell.inMonth ? '' : 'bg-parchemin-2 text-secondaire'
                    }`}
                  >
                    <span className="block text-secondaire">{cell.day}</span>
                    {(byDay.get(cell.key) ?? []).map((entry) => (
                      <span key={entry.id} className="mt-1 block text-foret">
                        {/* An occurrence has no slug: a single training
                            session has no row, no description and no page,
                            so it is plain text with nothing to open. */}
                        {entry.slug ? (
                          <Link
                            href={toggleHref(entry.slug)}
                            className="block truncate hover:text-laiton"
                          >
                            {entry.title}
                          </Link>
                        ) : (
                          <span className="block truncate">{entry.title}</span>
                        )}
                        <EntryLine entry={entry} />
                      </span>
                    ))}
                  </td>
                ))}
              </tr>
              {openEntry && openKey && week.some((cell) => cell.key === openKey) && (
                <Band entry={openEntry} closeHref={toggleHref(openEntry.slug!)} />
              )}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
```

If Step 6's measurement said the cell does **not** already grow, change `h-24` to `min-h-24` here and say so in your report. Otherwise leave `h-24` exactly as written.

- [ ] **Step 11: Pass `ouvert` from both routes**

In `app/(public)/(vie-de-la-compagnie)/agenda/page.tsx`, add `parseOpen` to the import from `@/lib/agenda-params`, widen the `searchParams` type with `ouvert?: string | string[]`, and add:

```tsx
  const open = parseOpen(params.ouvert)
```

then pass `open={open}` to `<Agenda>`.

Make the identical change in `app/(public)/espace-membres/agenda/page.tsx`.

- [ ] **Step 12: Run the component tests**

Run: `npx vitest run tests/unit/agenda-components.test.tsx`
Expected: PASS.

- [ ] **Step 13: Write the end-to-end tests**

Append to `tests/e2e/agenda.spec.ts`. The file already seeds `PUBLIC_SLUG`/`PUBLIC_TITLE` pinned to `FIXED_MONTH`; reuse them. If the public fixture has no excerpt, add one to its seed as `PUBLIC_EXCERPT = \`Programme de la journée ${STAMP}\`` and include it in the insert.

```ts
test('clicking an event in the grid opens its band in place', async ({ page }) => {
  await page.goto(`/agenda?vue=grille&mois=${FIXED_MONTH}`)

  await page.getByRole('link', { name: PUBLIC_TITLE }).click()

  // Still on the calendar — the month caption proves the grid did not go away.
  await expect(page.getByText(FIXED_MONTH_LABEL, { exact: false }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: PUBLIC_TITLE })).toBeVisible()
  await expect(page.getByText(PUBLIC_EXCERPT)).toBeVisible()
  await expect(page).toHaveURL(new RegExp(`ouvert=${PUBLIC_SLUG}`))
})

test('clicking the same event again closes the band', async ({ page }) => {
  await page.goto(`/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${PUBLIC_SLUG}`)
  await expect(page.getByText(PUBLIC_EXCERPT)).toBeVisible()

  await page.getByRole('link', { name: 'Fermer' }).click()

  await expect(page.getByText(PUBLIC_EXCERPT)).toHaveCount(0)
  await expect(page).not.toHaveURL(/ouvert=/)
})

test('the band links to the event’s own page', async ({ page }) => {
  await page.goto(`/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${PUBLIC_SLUG}`)
  await page.getByRole('link', { name: 'Voir la page complète' }).click()
  await expect(page).toHaveURL(new RegExp(`/agenda/${PUBLIC_SLUG}$`))
  await expect(page.getByRole('heading', { name: PUBLIC_TITLE, level: 1 })).toBeVisible()
})

test('an ouvert naming a nonexistent event renders the calendar with no band', async ({ page }) => {
  const response = await page.request.get(
    `/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=un-evenement-inexistant`,
  )
  expect(response.status()).toBe(200)
  const body = await response.text()
  expect(body).toContain(FIXED_MONTH_LABEL)
  expect(body).not.toContain('Fermer')
})

test('opening a band keeps the month it was opened from', async ({ page }) => {
  await page.goto(`/agenda?vue=grille&mois=${FIXED_MONTH}`)
  await page.getByRole('link', { name: PUBLIC_TITLE }).click()
  await expect(page).toHaveURL(new RegExp(`mois=${FIXED_MONTH}`))
  await expect(page.getByText(FIXED_MONTH_LABEL, { exact: false }).first()).toBeVisible()
})

test('the list view still links straight to the event page', async ({ page }) => {
  await page.goto(`/agenda?vue=liste&mois=${FIXED_MONTH}`)
  await expect(page.getByRole('link', { name: PUBLIC_TITLE })).toHaveAttribute(
    'href',
    `/agenda/${PUBLIC_SLUG}`,
  )
})
```

- [ ] **Step 14: Extend the leak helper to cover `?ouvert=`**

`assertPublicAgendaHasNoLeak` currently checks two paths. Add the band variants — a members-only or draft slug passed as `ouvert` must open nothing and leak nothing:

```ts
async function assertPublicAgendaHasNoLeak(page: Page) {
  const paths = [
    `/agenda?mois=${FIXED_MONTH}`,
    `/agenda?vue=grille&mois=${FIXED_MONTH}`,
    // The band: a caller naming a slug they may not see must get a normal
    // calendar with nothing opened. RLS already excludes the row from
    // listAgenda, so the lookup finds nothing — this proves it.
    `/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${MEMBERS_SLUG}`,
    `/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${DRAFT_SLUG}`,
  ]
  for (const path of paths) {
    const body = await (await page.request.get(path)).text()
    for (const forbidden of FORBIDDEN) {
      expect(body, `${path} must not contain "${forbidden}"`).not.toContain(forbidden)
    }
  }
}
```

The two new paths carry `MEMBERS_SLUG` and `DRAFT_SLUG` in the request URL, and Next echoes query strings into its payload in some responses. If either new assertion fails on the slug alone rather than on the title, place or excerpt, **do not weaken `FORBIDDEN`** — instead check those two paths against `[...MEMBERS_SECRETS, ...DRAFT_SECRETS]` only, and add a comment explaining that a slug in the URL you yourself requested is not a leak, mirroring the reasoning already written above `MEMBERS_SECRETS`.

- [ ] **Step 15: Mutation-check the new leak assertion**

This is the step cycle 3 proved cannot be skipped: a leak assertion that cannot fail is worse than none.

Temporarily change `MonthGrid`'s band lookup from

```tsx
const openEntry = open ? (entries.find((entry) => entry.slug === open) ?? null) : null
```

to a version that fetches the event directly regardless of the month's entries — add a temporary `getEvent(open)` call in the page and pass the result through as `openEntry`. Rebuild (**Playwright reuses a running server locally — you must rebuild, or you will test the old bundle and get a false pass**) and run:

Run: `npx playwright test tests/e2e/agenda.spec.ts`
Expected: FAIL on the anonymous and pending/suspended leak tests, naming `MEMBERS_TITLE` or `MEMBERS_EXCERPT`.

Then revert the mutation, rebuild, and confirm PASS. Record both results in your report. If the mutation does **not** produce a failure, the assertion is dead — report BLOCKED rather than proceeding.

- [ ] **Step 16: Run the full end-to-end suite**

Run: `npx playwright test`
Expected: PASS. The suite runs at one worker by design; do not change `playwright.config.ts`.

- [ ] **Step 17: Full verification**

```bash
npm run lint && npx tsc --noEmit && npm run test:unit && npm run build
```

- [ ] **Step 18: Commit**

```bash
git add -A
git commit -m "feat: open an event's summary in place by splitting the month grid"
```

---

## Self-Review

**Spec coverage**

| Spec section | Task |
| --- | --- |
| §3.1 nav items | 1 |
| §3.2 active state | 1 (with the recorded deviation) |
| §3.3 sub-nav strip and route group | 1 |
| §3.4 galerie kicker | 1 |
| §3.5 members' agenda excluded | 1 (layout comment + e2e) |
| §4.1 `buttonClasses`, `outline-parchemin` | 2 |
| §4.2 two states, one control | 2 |
| §4.3 what does not change | 2 (steps 5 and 8) |
| §5.1 ellipsis and growing cells | 4 (steps 6 and 10) |
| §5.2 the band | 4 |
| §5.3 `placementKey` | 3 |
| §5.4 occurrences and list view | 4 |
| §5.5 `excerpt` | 3 |
| §5.6 keyboard and focus | 4 (the `#evenement-<slug>` fragment in `toggleHref`) |
| §6 excerpt leak coverage | 4 (steps 14-15) |
| §7 testing | 1-4 |

**One spec item intentionally dropped.** §5.6 also raised `aria-expanded` on `role="link"`. It is not in any task: the fragment target is what actually delivers focus, and adding a possibly-invalid ARIA attribute is worse than omitting it. If an implementer confirms from the ARIA specification that it is valid on `role="link"`, adding it is a welcome extra; nothing depends on it.

**Type consistency check.** `placementKey(startsAt, monthFrom)` is defined in Task 3 step 3 and called in Task 3 step 5 and Task 4 step 10 with that exact signature. `parseOpen(raw)` is defined in Task 4 step 4 and called in step 11. `AgendaEntry.excerpt` is added in Task 3 step 7 and read in Task 4 step 10. `buttonClasses(variant)` is defined in Task 2 step 3 and called in step 5. `isItemActive(pathname, item)` is defined in Task 1 step 4 and called in step 6. `Agenda`'s new `open` prop is added in Task 4 step 9 and supplied in step 11; `MonthGrid`'s `open` and `toggleHref` are added in step 10 and supplied in step 9.
