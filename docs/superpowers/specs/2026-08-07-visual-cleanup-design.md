# Visual Cleanup: Header, Account Button, Calendar Band

**Date:** 2026-08-07
**Status:** Approved, ready for implementation planning
**Cycle:** 4 (see §9 for what follows)

---

## 1. Context

Cycles 1 through 3 added surfaces steadily and never revisited the frame around
them. The header now carries seven items plus a `Connexion` link styled exactly
like the seven, so the one control that changes what the site *is* for you looks
like a page among pages. The calendar grid, built last cycle, lets a long title
overflow its cell and offers no way to read an event without leaving the month
you were looking at.

This cycle changes presentation only. No migration, no schema change, no policy
change, no new data. That is what makes it small, and it is the reason it can
land between cycle 3 and the session-roster work that follows.

**Language:** French throughout. This document is in English; all user-facing
strings and route segments are French.

**No invented content.** The club is real. Nothing in this cycle writes a row,
and no copy in it names a person, price, date, or place.

## 2. Scope

Three changes, agreed with the club's webmaster:

1. Group `Actualités`, `Agenda` and `Galerie` under a single header item,
   `Vie de la compagnie`, with a sub-navigation strip on the pages themselves.
2. Make the account control visually distinct from the navigation, in the style
   of the home page's `Nous rejoindre` button, and collapse its signed-in state
   to a single control.
3. In the calendar's month grid: ellipsise titles, let a busy day grow its cell,
   and let clicking an event split the calendar open at its week to show a
   summary band — without leaving the page.

Explicitly out of scope: anything touching `supabase/migrations/`, the members'
area navigation, and the list view's behaviour.

## 3. The header

### 3.1 Nav items

`lib/nav.ts`'s `NAV_ITEMS` becomes five entries:

| Label | href |
| --- | --- |
| La Compagnie | `/la-compagnie` |
| Tradition | `/tradition-et-chevalerie` |
| Pratiquer | `/pratiquer` |
| Vie de la compagnie | `/actualites` |
| Contact | `/contacts` |

`Vie de la compagnie` links to `/actualites`: the group's default view, and the
one the club updates most often. There is no `/vie-de-la-compagnie` page. The
label names a group; the destination is a real page that already exists.

### 3.2 Active state

Today `isActive(pathname, href)` matches the item's own href and its children.
That is not enough for the new item, whose href is `/actualites` but which must
also be active on `/agenda` and `/galerie`.

`NavItem` gains an optional field:

```ts
export type NavItem = {
  label: string
  href: string
  /** Additional path prefixes this item owns. Only the grouped item uses it. */
  alsoOwns?: string[]
}
```

`isActive` takes the item rather than a bare href and returns true when the
pathname matches `href` or any `alsoOwns` entry under the existing
prefix-with-trailing-slash rule. The four ungrouped items have no `alsoOwns` and
behave exactly as they do today — this must be asserted, not assumed.

### 3.3 The sub-navigation strip

Six routes display it: `/actualites`, `/actualites/[slug]`, `/agenda`,
`/agenda/[slug]`, `/galerie`, `/galerie/[slug]`.

Rather than repeat it in six files, those three directories move into a route
group:

```
app/(public)/(vie-de-la-compagnie)/
  layout.tsx        <- new, renders the strip
  actualites/
  agenda/
  galerie/
```

Route groups do not appear in URLs. Every address on the site is unchanged; this
is a directory move plus one new file.

The strip is a new component, `components/layout/GroupSubNav.tsx`. It reuses
`SectionSubNav`'s markup and classes verbatim so the group is visually
indistinguishable from `La Compagnie`'s sub-navigation. It does not reuse the
component itself: `SectionSubNav` derives its items from the MDX content tree
via `listContentPages`, and these three routes are not MDX pages.

Its items are a hand-written list in `lib/nav.ts`:

```ts
export const VIE_ITEMS: NavItem[] = [
  { label: 'Actualités', href: '/actualites' },
  { label: 'Agenda', href: '/agenda' },
  { label: 'Galerie', href: '/galerie' },
]
```

`GroupSubNav` is a **client** component reading `usePathname`, for the same
reason `SiteNav` is one: a layout receives no pathname, and the active item
cannot be derived without it. It follows `SiteNav`'s existing precedent exactly
— the smallest possible client boundary, holding nothing but the active-item
calculation. The route group's `layout.tsx` stays a server component and simply
renders it.

### 3.4 Kicker consistency

`/galerie`'s `SectionHeading` kicker changes from `En images` to
`Vie de la compagnie`, matching `/actualites` and `/agenda`, which already use
it.

### 3.5 What is deliberately excluded

`/espace-membres/agenda` does not get the strip. It sits inside the members'
area under that area's own navigation, and the strip's links lead back out to
the public calendar a member has just left.

## 4. The account control

### 4.1 Button styling

`components/ui/Button.tsx` currently hard-codes its variant classes inside a
`<Link>`. The account control needs a `<button>` with the same appearance, so
the class strings are extracted:

```ts
export function buttonClasses(variant: Variant): string
```

`Button` becomes a thin wrapper over it. No existing button changes visually.

A fourth variant is added:

```
outline-parchemin: 'border border-laiton text-foret hover:bg-laiton hover:text-[#111F17]'
```

**Why not the existing `outline` variant.** That one is `text-laiton-clair`,
designed for the Hero's dark image ground, where it is correct. On the header's
`--parchemin`, `--laiton-clair` measures **1.71:1** and `--laiton` measures
**3.23:1** — both under the 4.5:1 floor `tests/unit/contrast.test.ts` enforces
for `label-caps` text. `--foret` measures **10.57:1**.

The brass *border* at 3.23:1 is above the 3:1 floor that applies to a non-text
boundary, so the button still reads as brass-edged. The hover pair
(`--laiton` ground, `#111F17` text) is the one `outline` already uses and the
contrast suite already covers.

### 4.2 Two states, one control

**Signed out:** `Connexion`, rendered with `outline-parchemin`.

**Signed in:** a single button showing the member's display name, opening a
menu containing, in order:

- Espace membres
- Mon profil
- Administration *(publishers only, as today)*
- Déconnexion

The separate top-level `Espace membres` link is removed from the header.

### 4.3 What does not change

`AccountControl` keeps its entire current design:

- The session is read in the browser, not on the server, so the statically
  prerendered MDX pages stay static. The documented rationale in that file
  remains accurate and stays.
- The `min-w` reservation that prevents the nav jumping when the signed-in swap
  lands.
- Escape closes the menu and restores focus to the button; a pointer-down
  outside closes it.
- `MobileMenu` renders the same component and inherits all of the above.

**Removing `Espace membres` from the header is not an access-control change.**
It never was one: `/espace-membres` enforces its own gate, and the file's own
comment records that the worst case here is a member seeing `Connexion` for a
moment or wasting one click. This changes discoverability only.

## 5. The calendar

### 5.1 Cells

- Each entry's title becomes a single `truncate` line — ellipsised, never
  wrapping, never widening its column inside the `table-fixed` grid.
- The cell's `h-24` becomes `min-h-24`. A day with several entries grows, and
  its week row grows with it; other rows are unaffected. Nothing is ever
  hidden and there is no overflow control to click.

### 5.2 The band

A new URL parameter, `ouvert=<slug>`, parsed and validated in
`lib/agenda-params.ts` beside `vue` and `mois`.

In **grid view**, an entry's title is a link to the current URL with
`ouvert=<its slug>` added — or, when that slug is already open, with `ouvert`
removed. The same click therefore opens and closes. The band's `Fermer` control
is that second link again.

Every such link is built by `Agenda.tsx`'s existing `href()` helper, extended to
carry `ouvert`, so `vue`, `mois` and `basePath` are always preserved. Opening a
band must never silently move the visitor to a different month, back to the
default view, or — on `/espace-membres/agenda` — out to the public calendar.
`MonthGrid` therefore receives a link builder from `Agenda` rather than
assembling URLs itself.

The band renders as a `<tr>` containing a single `<td colspan="7">`, inserted
directly after the week row that holds the event. That is what splits the
calendar rather than floating a panel over it.

Its content: category label, title, the formatted when-line
(`formatParisWhen`), place, excerpt, and a link to `/agenda/<slug>`. It stays a
few lines tall so the rest of the month remains on screen — which is the entire
point of opening it in place.

**Unknown slugs are not errors.** If `ouvert` names a slug that is not among the
entries for the displayed month, no band renders and the calendar is otherwise
normal. This covers a stale link, a month change with `ouvert` still attached,
and a hand-edited URL, including one naming an event the caller may not see.

### 5.3 Placement — the load-bearing rule

`MonthGrid` already places a multi-month event on the first day of its span that
falls inside the displayed month: its own start day, or the month's first day
when the event started earlier. An event running 15 May to 15 June sits on 1
June when June is displayed.

**The band must split at that placed week, not at the event's real start date.**

This is the same seam that produced cycle 3's final-review finding F1, where a
correct query and a correct grid were each verified in isolation while the join
between them silently discarded every multi-month event. To keep the rule from
living in two places, it moves out of the component into `lib/month-grid.ts` as
a named exported function:

```ts
/** The 'YYYY-MM-DD' cell an entry occupies in the given month's grid. */
export function placementKey(entry: AgendaEntry, monthFrom: Date): string
```

Both the cell bucketing and the band's week selection call it. One rule, one
place, one test.

### 5.4 What the band does not apply to

- **Occurrences.** A generated training session has `slug: null`, no row, no
  description and no page. Occurrences stay plain, unclickable text, exactly as
  today.
- **List view.** Its titles keep linking straight to `/agenda/<slug>`. That is
  the real, shareable URL, and it is untouched.

### 5.5 Data

`AgendaEntry` gains `excerpt: string`. `EVENT_COLUMNS` already selects the
column; it was simply not carried through. Occurrences receive `''`.

No query changes. `listAgenda` is untouched.

### 5.6 Keyboard and focus

The toggle link's `href` carries a fragment targeting the band's `id`, so a
keyboard user lands inside the band after the navigation rather than at the top
of the page.

Whether `aria-expanded` is valid on `role="link"` is to be **checked against the
ARIA specification during implementation**, not assumed. If it is not, the band
is announced through its heading and the fragment target alone.

## 6. Security

Nothing in this cycle changes what any caller can read. There is no migration,
no policy, no grant, no new query, and no new server action. RLS remains the
only thing deciding which events come back, and `listAgenda`'s `Scope`
narrowing is unchanged.

One surface does gain a field it did not render before: **the excerpt now
appears on the calendar.** A caller could already retrieve it — it is in
`EVENT_COLUMNS` and governed by the same policies as the title — so this
exposes nothing new. But the cycle-3 leak tests search public responses for
members-only fixture strings, and their coverage of the excerpt must be
established rather than presumed. Cycle 3's Task 5 review found one such
assertion structurally dead, requested with parameters that made it incapable
of failing.

## 7. Testing

**Unit**

- `isActive` lights `Vie de la compagnie` on `/actualites`, `/agenda`,
  `/galerie` and on a detail page under each.
- `isActive` behaviour for the four ungrouped items is unchanged, including the
  `/pratiquer` vs `/pratiquer-ailleurs` prefix case already covered.
- `parseOpen` rejects arrays, empty strings and junk, and returns `null` for
  each.
- `placementKey` for: an event starting inside the month; an event starting in a
  prior month and running into it; an event ending after the month; an
  occurrence.
- The band's week selection for a multi-month event viewed from its second
  month — the F1 case, asserted directly.

**End-to-end**

- Grid view: click an event title, assert the band appears with that event's
  title and excerpt.
- Click the same title again, assert the band is gone.
- Follow `Voir la page complète`, assert arrival at `/agenda/<slug>`.
- `?ouvert=` naming a nonexistent slug renders the calendar with no band and no
  error.
- The header shows five items; `Vie de la compagnie` navigates to `/actualites`
  and the strip is present on all three group pages.

**Leak**

- A `membres`-visibility event's excerpt appears nowhere in the public agenda's
  HTML, including with `?ouvert=` set to that event's slug.

**Contrast**

- `outline-parchemin`'s resting pair (`--foret` on `--parchemin`) and its border
  (`--laiton` on `--parchemin`) measured against the 4.5:1 and 3:1 floors
  respectively.

## 8. Files

**Modify**

- `lib/nav.ts` — five items, `alsoOwns`, `VIE_ITEMS`, `isActive` signature
- `lib/agenda-params.ts` — `parseOpen`
- `lib/month-grid.ts` — exported `placementKey`
- `lib/events.ts` — `excerpt` on `AgendaEntry`
- `components/ui/Button.tsx` — `buttonClasses`, `outline-parchemin`
- `components/layout/SiteNav.tsx`, `MobileMenu.tsx` — new `isActive` signature
- `components/layout/AccountControl.tsx` — button styling, single control
- `components/agenda/MonthGrid.tsx` — truncation, `min-h`, band
- `app/(public)/galerie/page.tsx` — kicker

**Create**

- `app/(public)/(vie-de-la-compagnie)/layout.tsx`
- `components/layout/GroupSubNav.tsx`

**Move** (no URL changes)

- `app/(public)/{actualites,agenda,galerie}/` →
  `app/(public)/(vie-de-la-compagnie)/{actualites,agenda,galerie}/`

## 9. What follows

Unchanged from cycle 3's §11, and none of it is affected by this cycle:

1. Prix général session rosters — who welcomes guests on which half-day
2. External registration — anonymous writes, a posture the site has never had
3. Carpooling
4. Members-only posts
5. Self-service email change
6. iCal export — needs a revocable-token design
7. `cacheComponents` migration

Still outstanding from earlier cycles, for the club rather than for code: the
board members' names, the prices, two schedule rows, and confirmation of the
four event category labels.
