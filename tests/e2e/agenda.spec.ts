import { test, expect, type Page } from '@playwright/test'
import {
  createApprovedMember,
  createPendingMember,
  createPublisher,
  createSuspendedAuthor,
  deletePublisher,
} from './fixtures'
import { createClient } from '@supabase/supabase-js'

const PASSWORD = 'motdepasse-de-test-42'
const SUSPENDED_PASSWORD = 'motdepasse-de-test-43'
const STAMP = Date.now()

const MEMBER_EMAIL = `agenda-membre-${STAMP}@example.test`
const PENDING_EMAIL = `agenda-attente-${STAMP}@example.test`
const SUSPENDED_EMAIL = `agenda-suspendu-${STAMP}@example.test`

const PUBLIC_SLUG = `agenda-public-${STAMP}`
const PUBLIC_TITLE = `Concours ouvert ${STAMP}`
const PUBLIC_EXCERPT = `Programme de la journée ${STAMP}`
const MEMBERS_SLUG = `agenda-membres-${STAMP}`
const MEMBERS_TITLE = `Réunion confidentielle ${STAMP}`
const MEMBERS_PLACE = `Salle du bureau ${STAMP}`
const MEMBERS_EXCERPT = `Ordre du jour confidentiel ${STAMP}`
const DRAFT_SLUG = `agenda-brouillon-${STAMP}`
const DRAFT_TITLE = `Idée de concours ${STAMP}`
const DRAFT_PLACE = `Local matériel ${STAMP}`
const DRAFT_EXCERPT = `Brouillon non publié ${STAMP}`
const SPANNING_SLUG = `agenda-prix-general-${STAMP}`
const SPANNING_TITLE = `Prix général ${STAMP}`

// Pinned rather than "in N days": /agenda and /espace-membres/agenda both
// default to the current Paris month, so a fixture seeded relative to
// Date.now() rolls into next month for roughly the last week of every
// month, failing tests that have nothing wrong with them. 2027-01 is also
// clear of the spanning event's May-June 2027 window below.
const FIXED_MONTH = '2027-01'
const FIXED_MONTH_INSTANT = '2027-01-15T18:00:00Z'
const FIXED_MONTH_LABEL = 'janvier 2027'

// Everything the members-only and draft rows must never leak, checked
// against raw response bodies throughout this file. `place` and `excerpt`
// carry the run's own stamp rather than staying at their '' default: a
// field defaulted to '' cannot expose a leak, because the assertion would
// be searching the body for an empty string and always "pass".
//
// Split from the slugs: a detail page's own URL is `/agenda/<slug>`, and
// Next embeds the requested route segment in its response regardless of
// what the server component does — checking a slug against its own detail
// page's body is checking the URL against itself, not for a leak. The
// slugs stay meaningful on the list/grid pages, where nothing should ever
// render a link to an event a given caller can't see.
const MEMBERS_SECRETS = [MEMBERS_TITLE, MEMBERS_PLACE, MEMBERS_EXCERPT]
const DRAFT_SECRETS = [DRAFT_TITLE, DRAFT_PLACE, DRAFT_EXCERPT]
const FORBIDDEN = [...MEMBERS_SECRETS, MEMBERS_SLUG, ...DRAFT_SECRETS, DRAFT_SLUG]

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let memberId: string
let pendingId: string
let suspendedId: string

// Slugs carry a timestamp and every row is deleted afterwards: gallery.spec
// and publishing.spec leave fixed-slug fixtures behind, so a second local run
// without `npx supabase db reset` fails on duplicates. Do not add to that.
test.beforeAll(async () => {
  memberId = await createApprovedMember(MEMBER_EMAIL, PASSWORD, 'Membre Agenda')
  pendingId = await createPendingMember(PENDING_EMAIL, PASSWORD)
  suspendedId = await createSuspendedAuthor(SUSPENDED_EMAIL, SUSPENDED_PASSWORD)

  // Every row sets `place` and `excerpt` explicitly, even to '': insert()
  // with an array batches into one statement whose columns are the union of
  // every object's keys, so a row missing a key a sibling row has gets an
  // explicit SQL null for that column rather than falling back to the
  // table's default and fails a not-null constraint. This file hit exactly
  // that once (see task-5-report.md) — its beforeAll's insert() error went
  // unchecked, so the fixture silently no-op'd and every other test failed
  // on missing data instead of pointing at the real problem. Checked below.
  const { error } = await admin.from('events').insert([
    {
      slug: PUBLIC_SLUG,
      title: PUBLIC_TITLE,
      category_slug: 'concours',
      visibility: 'public',
      place: 'Stade Le Tiec',
      excerpt: PUBLIC_EXCERPT,
      starts_at: FIXED_MONTH_INSTANT,
    },
    {
      slug: MEMBERS_SLUG,
      title: MEMBERS_TITLE,
      category_slug: 'vie_de_la_compagnie',
      visibility: 'membres',
      place: MEMBERS_PLACE,
      excerpt: MEMBERS_EXCERPT,
      starts_at: FIXED_MONTH_INSTANT,
    },
    {
      slug: DRAFT_SLUG,
      title: DRAFT_TITLE,
      category_slug: 'concours',
      visibility: 'brouillon',
      place: DRAFT_PLACE,
      excerpt: DRAFT_EXCERPT,
      starts_at: FIXED_MONTH_INSTANT,
    },
    // Coverage debt (task 3): the query filters on overlap, not start time,
    // so a multi-week event must appear on every month it spans, not only
    // the month it begins in. Spans mid-May 2027 to mid-June 2027.
    {
      slug: SPANNING_SLUG,
      title: SPANNING_TITLE,
      category_slug: 'concours',
      visibility: 'public',
      place: 'Stade Le Tiec',
      excerpt: '',
      starts_at: '2027-05-15T08:00:00Z',
      ends_at: '2027-06-15T18:00:00Z',
    },
  ])
  if (error) throw error
})

test.afterAll(async () => {
  const { error } = await admin
    .from('events')
    .delete()
    .in('slug', [PUBLIC_SLUG, MEMBERS_SLUG, DRAFT_SLUG, SPANNING_SLUG])
  if (error) throw error

  await deletePublisher(memberId)
  await deletePublisher(pendingId)
  await deletePublisher(suspendedId)
})

async function signIn(page: Page, email: string, password: string = PASSWORD) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(password)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  // Waiting for the redirect is what proves the Set-Cookie landed; without
  // it the next navigation can race the cookie write and arrive signed out.
  await expect(page).toHaveURL(/\/admin\/articles/)
}

/** fr-FR, Europe/Paris, "long month year" — computed independently of
 * lib/agenda-params.ts's monthLabel() so this test isn't tautological
 * against a shared bug in that formatter. */
function parisMonthLabel(instant: Date): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris',
    month: 'long',
    year: 'numeric',
  }).format(instant)
}

/**
 * `/agenda`'s list and grid views, for whatever caller `page` currently is
 * (including anonymous). Both views change what listAgenda fetches and how
 * it renders, so both get checked against the raw body — never the DOM,
 * per cycle 1: data can sit in the flight payload while the screen shows
 * only a refusal.
 */
async function assertPublicAgendaHasNoLeak(page: Page) {
  for (const path of [`/agenda?mois=${FIXED_MONTH}`, `/agenda?vue=grille&mois=${FIXED_MONTH}`]) {
    const body = await (await page.request.get(path)).text()
    for (const forbidden of FORBIDDEN) {
      expect(body, `${path} must not contain "${forbidden}"`).not.toContain(forbidden)
    }
  }

  // The band: a caller naming a slug they may not see must get a normal
  // calendar with nothing opened. RLS already excludes the row from
  // listAgenda, so the lookup finds nothing — this proves it.
  //
  // Checked against *_SECRETS, not FORBIDDEN: Next's own RSC flight payload
  // echoes the requested search params (including `ouvert`) back into the
  // response body for router state, regardless of what the page renders — a
  // slug in the URL you yourself requested is not a leak. Confirmed live:
  // checking the slug here fails on that echo alone, not on any rendered
  // title, place or excerpt. Same reasoning as the comment above
  // MEMBERS_SECRETS for detail-page URLs.
  const bandPaths = [
    { path: `/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${MEMBERS_SLUG}`, secrets: MEMBERS_SECRETS },
    { path: `/agenda?vue=grille&mois=${FIXED_MONTH}&ouvert=${DRAFT_SLUG}`, secrets: DRAFT_SECRETS },
  ]
  for (const { path, secrets } of bandPaths) {
    const body = await (await page.request.get(path)).text()
    for (const forbidden of secrets) {
      expect(body, `${path} must not contain "${forbidden}"`).not.toContain(forbidden)
    }
  }
}

/**
 * Both the members-only and the draft event's detail pages must 404 for a
 * caller who isn't an approved member (draft: for anyone at all), and the
 * 404 response body itself — not merely its status — must carry none of
 * the event's data. A 404 that renders the event underneath is still a leak.
 */
async function assertDetailPagesAre404AndLeakFree(page: Page) {
  const cases = [
    { slug: MEMBERS_SLUG, secrets: MEMBERS_SECRETS },
    { slug: DRAFT_SLUG, secrets: DRAFT_SECRETS },
  ]
  for (const { slug, secrets } of cases) {
    const response = await page.request.get(`/agenda/${slug}`)
    expect(response.status(), `/agenda/${slug} must 404`).toBe(404)
    const body = await response.text()
    for (const forbidden of secrets) {
      expect(body, `/agenda/${slug} body must not contain "${forbidden}"`).not.toContain(forbidden)
    }
  }
}

async function assertMembersAgendaHasNoLeak(page: Page, label: string) {
  // Must carry ?mois=: this page defaults to the current Paris month like
  // /agenda does, and the fixtures are pinned to FIXED_MONTH. Without this
  // parameter the seeded rows are never inside the queried window and every
  // caller passes regardless of what the page does — confirmed live: a
  // mutation making 'membres' events world-readable left this helper silent
  // until ?mois= was added (see task-5-report.md's "Important A").
  const body = await (
    await page.request.get(`/espace-membres/agenda?mois=${FIXED_MONTH}`)
  ).text()
  for (const forbidden of FORBIDDEN) {
    expect(
      body,
      `/espace-membres/agenda?mois=${FIXED_MONTH} (${label}) must not contain "${forbidden}"`,
    ).not.toContain(forbidden)
  }
}

test('a visitor sees public events on the agenda', async ({ page }) => {
  await page.goto(`/agenda?mois=${FIXED_MONTH}`)
  await expect(page.getByText(PUBLIC_TITLE)).toBeVisible()
})

test("an anonymous visitor's response bodies carry no members-only or draft data", async ({
  page,
}) => {
  await assertPublicAgendaHasNoLeak(page)
  await assertDetailPagesAre404AndLeakFree(page)
  // response.text() follows the redirect to /connexion and reads the final
  // body, so this also proves the redirect target carries nothing.
  await assertMembersAgendaHasNoLeak(page, 'signed out')
})

test("a pending member's response bodies carry exactly what an anonymous visitor sees", async ({
  page,
}) => {
  // Cycle 1's own shape: signed in, but not yet approved, is not the same
  // as signed out, and is_approved_member() must refuse both identically.
  await signIn(page, PENDING_EMAIL)
  await assertPublicAgendaHasNoLeak(page)
  await assertDetailPagesAre404AndLeakFree(page)
  await assertMembersAgendaHasNoLeak(page, 'pending')
})

test("a suspended member's response bodies carry exactly what an anonymous visitor sees", async ({
  page,
}) => {
  await signIn(page, SUSPENDED_EMAIL, SUSPENDED_PASSWORD)
  await assertPublicAgendaHasNoLeak(page)
  await assertDetailPagesAre404AndLeakFree(page)
  await assertMembersAgendaHasNoLeak(page, 'suspended')
})

test('a signed-in approved member sees no members-only data on the public /agenda', async ({
  page,
}) => {
  // /agenda always asks listAgenda for 'public' regardless of who is
  // asking, so a signed-in, approved member's /agenda is byte-for-byte the
  // same audience as a stranger's. This member legitimately sees the
  // members-only event elsewhere (next test) — the invariant under test
  // here is specifically the public route, so detail-page and
  // /espace-membres/agenda checks don't apply to this caller.
  await signIn(page, MEMBER_EMAIL)
  await assertPublicAgendaHasNoLeak(page)
})

test('an approved member sees the members-only event and can open it', async ({ page }) => {
  await signIn(page, MEMBER_EMAIL)

  await page.goto(`/espace-membres/agenda?mois=${FIXED_MONTH}`)
  await expect(page.getByText(MEMBERS_TITLE)).toBeVisible()

  await page.goto(`/agenda/${MEMBERS_SLUG}`)
  await expect(page.getByRole('heading', { name: MEMBERS_TITLE })).toBeVisible()
})

test('the grid view shows a seeded event in the month it was seeded for', async ({ page }) => {
  await page.goto(`/agenda?vue=grille&mois=${FIXED_MONTH}`)
  const table = page.locator('table')
  await expect(table).toBeVisible()
  await expect(table.getByText(FIXED_MONTH_LABEL)).toBeVisible()
  await expect(table.getByText(PUBLIC_TITLE)).toBeVisible()
})

test('a malformed month parameter falls back to the current month instead of erroring', async ({
  page,
}) => {
  // The list view (the default) renders no current-month heading at all —
  // only the previous/next links in Agenda.tsx's toolbar, and MonthGrid's
  // <caption> is the one element that actually names the month being
  // shown. Asserting on it (rather than, say, `getByText` of the month
  // label anywhere on the list view) is what makes this test discriminate:
  // a first draft asserted the *list* view's page text against this same
  // label and passed even when the fallback was mutated to return next
  // month, because the toolbar's "previous month" link then read exactly
  // the asserted string. Verified live — see task-5-report.md's "Important
  // B" for the mutation and its (correct) failure.
  await page.goto('/agenda?vue=grille&mois=septembre')
  await expect(page.locator('table caption')).toHaveText(parisMonthLabel(new Date()))
})

test('the agenda is reachable from the main navigation', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Agenda' }).first().click()
  await expect(page).toHaveURL(/\/agenda/)
})

test('a multi-week event appears on every month it spans, and not beyond', async ({ page }) => {
  // Task 3 changed the query from filtering on start time to filtering on
  // overlap so a multi-week event (the club's prix général) shows on every
  // month it runs through, not only the month it begins in. That change had
  // no automated coverage anywhere before this test.
  await page.goto('/agenda?mois=2027-05')
  await expect(page.getByText(SPANNING_TITLE)).toBeVisible()

  await page.goto('/agenda?mois=2027-06')
  await expect(page.getByText(SPANNING_TITLE)).toBeVisible()

  // Negative control: a month the event does not touch.
  await page.goto('/agenda?mois=2027-07')
  await expect(page.getByText(SPANNING_TITLE)).toHaveCount(0)
})

test('the grid view also shows the multi-week event on every month it spans', async ({
  page,
}) => {
  // Coverage debt fixed alongside the list-view test above: the grid used to
  // bucket every entry by placementKey(entry.startsAt) alone, so this exact
  // fixture (15 May -> 15 June 2027) was fetched for June but silently
  // dropped by the grid while still showing in June's list — the two views
  // disagreed about what exists. Table cell text, not just page text: proves
  // the entry landed inside the <table>, not merely somewhere on the page.
  await page.goto('/agenda?vue=grille&mois=2027-05')
  await expect(page.locator('table').getByText(SPANNING_TITLE)).toBeVisible()

  await page.goto('/agenda?vue=grille&mois=2027-06')
  await expect(page.locator('table').getByText(SPANNING_TITLE)).toBeVisible()

  // Negative control: a month the event does not touch.
  await page.goto('/agenda?vue=grille&mois=2027-07')
  await expect(page.locator('table').getByText(SPANNING_TITLE)).toHaveCount(0)
})

test('a publisher creates a public event and it appears on the agenda', async ({ page }) => {
  const email = `agenda-auteur-${Date.now()}@example.test`
  const title = `Concours créé ${Date.now()}`
  const id = await createPublisher(email, PASSWORD)
  try {
    await signIn(page, email)
    await page.goto('/admin/agenda/nouveau')

    await page.getByLabel('Titre').fill(title)
    // exact: true, not a label rename: "Date" is a substring of "Date de
    // fin" too, so without it getByLabel resolves to both fields.
    await page.getByLabel('Date', { exact: true }).fill('2027-05-15')
    await page.getByLabel('Heure de début').fill('09:00')
    await page.getByLabel('Lieu').fill('Stade Le Tiec')
    await page.getByLabel('Catégorie').selectOption('concours')
    await page.getByLabel('Visibilité').selectOption('public')
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    // The list, not the form: proves the row reached the database rather
    // than that the input still holds what was typed.
    await expect(page).toHaveURL(/\/admin\/agenda$/)
    await expect(page.getByText(title)).toBeVisible()

    await page.goto('/agenda?mois=2027-05')
    await expect(page.getByText(title)).toBeVisible()
  } finally {
    await admin.from('events').delete().eq('title', title)
    await deletePublisher(id)
  }
})

test('a publisher edits an event and the new title replaces the old one', async ({ page }) => {
  const email = `agenda-editeur-${Date.now()}@example.test`
  const originalTitle = `Avant modification ${Date.now()}`
  const updatedTitle = `Après modification ${Date.now()}`
  const slug = `agenda-edit-${Date.now()}`
  const publisherId = await createPublisher(email, PASSWORD)

  const { data: inserted, error } = await admin
    .from('events')
    .insert({
      slug,
      title: originalTitle,
      category_slug: 'concours',
      visibility: 'public',
      place: '',
      excerpt: '',
      starts_at: '2027-06-15T08:00:00Z',
    })
    .select('id')
    .single()
  if (error) throw error

  try {
    await signIn(page, email)
    await page.goto(`/admin/agenda/${inserted.id}`)
    await page.getByLabel('Titre').fill(updatedTitle)
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    // The list, not the form: proves the row was actually rewritten rather
    // than that the input still holds what was just typed into it.
    await expect(page).toHaveURL(/\/admin\/agenda$/)
    await expect(page.getByText(updatedTitle)).toBeVisible()
    await expect(page.getByText(originalTitle)).toHaveCount(0)
  } finally {
    await admin.from('events').delete().eq('id', inserted.id)
    await deletePublisher(publisherId)
  }
})

test('a publisher deletes an event and it disappears from the list and the database', async ({
  page,
}) => {
  const email = `agenda-suppresseur-${Date.now()}@example.test`
  const title = `À supprimer ${Date.now()}`
  const slug = `agenda-delete-${Date.now()}`
  const publisherId = await createPublisher(email, PASSWORD)

  const { data: inserted, error } = await admin
    .from('events')
    .insert({
      slug,
      title,
      category_slug: 'concours',
      visibility: 'public',
      place: '',
      excerpt: '',
      starts_at: '2027-06-16T08:00:00Z',
    })
    .select('id')
    .single()
  if (error) throw error

  try {
    await signIn(page, email)
    await page.goto(`/admin/agenda/${inserted.id}`)

    // The confirm() dialog names the event; accepting it is what proves the
    // button is the real delete, not just any submit on the page.
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Supprimer' }).click()

    await expect(page).toHaveURL(/\/admin\/agenda$/)
    await expect(page.getByText(title)).toHaveCount(0)

    // The database, not just the screen: a row hidden by the UI but still
    // present would pass the assertion above and be a leak.
    const { data: remaining } = await admin.from('events').select('id').eq('id', inserted.id)
    expect(remaining ?? []).toHaveLength(0)
  } finally {
    await admin.from('events').delete().eq('id', inserted.id)
    await deletePublisher(publisherId)
  }
})

test('unchecking "Journée entière" without typing a time is rejected, not defaulted to midnight', async ({
  page,
}) => {
  // Reproduces the bug verbatim: an all-day event edited to a timed one,
  // saved with the now-enabled but still-empty time field. toParisInstant
  // treats a blank time as 00:00 by design (for all-day events), so
  // saveEvent must reject a blank startsTime itself once allDay is false —
  // the input's `required` attribute alone does not protect a replayed
  // request.
  const email = `agenda-heure-manquante-${Date.now()}@example.test`
  const title = `Vide-grenier annuel ${Date.now()}`
  const slug = `agenda-heure-manquante-${Date.now()}`
  const originalStartsAt = '2027-09-21T00:00:00Z'
  const publisherId = await createPublisher(email, PASSWORD)

  const { data: inserted, error } = await admin
    .from('events')
    .insert({
      slug,
      title,
      category_slug: 'concours',
      visibility: 'public',
      place: '',
      excerpt: '',
      all_day: true,
      starts_at: originalStartsAt,
    })
    .select('id')
    .single()
  if (error) throw error

  try {
    await signIn(page, email)
    await page.goto(`/admin/agenda/${inserted.id}`)

    await page.getByLabel('Journée entière').uncheck()

    // The form's own `required` on the now-enabled time field would block
    // this submission natively before it ever reaches the server — which is
    // exactly the coverage gap: the brief's own reasoning is that `required`
    // is not a guarantee against a client that skips it (a replayed
    // request, an older cached bundle, a modified client). `novalidate`
    // reproduces that by skipping the browser's own client-side check, so
    // this exercises saveEvent's server-side rejection specifically.
    await page.evaluate(() => {
      const button = Array.from(document.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().startsWith('Enregistrer'),
      )
      button?.form?.setAttribute('novalidate', 'true')
    })
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    // getByRole('alert') alone also matches Next's own route announcer
    // (id="__next-route-announcer__"), which carries the same role but no
    // text; scoping by text picks out the form's own error paragraph.
    await expect(page.getByText("L'heure de début est obligatoire.")).toBeVisible()
    // Still on the edit page, not redirected as if the write had landed.
    await expect(page).toHaveURL(new RegExp(`/admin/agenda/${inserted.id}$`))

    const { data: row } = await admin
      .from('events')
      .select('starts_at, all_day')
      .eq('id', inserted.id)
      .single()
    // Compared as instants, not strings: Postgres round-trips the same
    // timestamp with a different textual format (offset, milliseconds)
    // than the ISO string this file wrote, which is not the bug under test
    // here.
    expect(new Date(row?.starts_at ?? '').getTime()).toBe(new Date(originalStartsAt).getTime())
    expect(row?.all_day).toBe(true)
  } finally {
    await admin.from('events').delete().eq('id', inserted.id)
    await deletePublisher(publisherId)
  }
})

test('a publisher creates a series, and cancelling a date removes that occurrence', async ({
  page,
}) => {
  const email = `agenda-serie-${Date.now()}@example.test`
  const title = `Entraînement créé ${Date.now()}`
  const id = await createPublisher(email, PASSWORD)
  try {
    await signIn(page, email)
    await page.goto('/admin/agenda/series/nouveau')

    await page.getByLabel('Titre').fill(title)
    await page.getByLabel('Jour').selectOption('2') // mardi
    await page.getByLabel('Heure de début').fill('18:00')
    await page.getByLabel('Heure de fin').fill('20:30')
    await page.getByLabel('Début de saison').fill('2027-09-01')
    await page.getByLabel('Fin de saison').fill('2027-09-30')
    await page.getByLabel('Catégorie').selectOption('entrainement')
    await page.getByLabel('Visibilité').selectOption('public')
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page).toHaveURL(/\/admin\/agenda$/)

    // September 2027 has Tuesdays on the 7th, 14th, 21st and 28th.
    await page.goto('/agenda?mois=2027-09')
    await expect(page.getByText(title)).toHaveCount(4)

    // Cancel one and confirm the calendar loses exactly that occurrence.
    await page.goto('/admin/agenda')
    await page.getByRole('link', { name: title }).click()
    await page.getByLabel('Date à annuler').fill('2027-09-14')
    await page.getByRole('button', { name: 'Annuler cette date' }).click()

    // addSeriesException redirects back to this same edit page, so its URL
    // never changes — waiting on the newly rendered exception is what proves
    // the round trip (insert, then the redirect's fresh render) actually
    // landed before navigating away. Without this, the next page.goto()
    // tears down the document while the server action's fetch is still
    // in flight and silently drops it: reproduced live against this exact
    // saveEvent/addSeriesException pattern — an immediate goto() after
    // click(), with no wait, loses the write 100% of the time in this
    // environment, for every server-action form in this file alike.
    await expect(page.getByText('mardi 14 septembre 2027')).toBeVisible()

    await page.goto('/agenda?mois=2027-09')
    await expect(page.getByText(title)).toHaveCount(3)
  } finally {
    await admin.from('event_series').delete().eq('title', title)
    await deletePublisher(id)
  }
})

test('a publisher removes a cancelled date and the suppressed occurrence reappears', async ({
  page,
}) => {
  // November 2027, not September or January: kept clear of this file's
  // other series/event fixtures so a concurrent run can't collide on the
  // same month's grid.
  const email = `agenda-serie-retrait-${Date.now()}@example.test`
  const title = `Entraînement retrait ${Date.now()}`
  const publisherId = await createPublisher(email, PASSWORD)

  // Seeded directly, not through the UI: this test is about removeSeriesException,
  // not about series creation (already covered above).
  const { data: inserted, error } = await admin
    .from('event_series')
    .insert({
      title,
      category_slug: 'entrainement',
      visibility: 'public',
      place: '',
      excerpt: '',
      weekday: 2, // mardi
      starts_time: '18:00',
      ends_time: '20:30',
      season_start: '2027-11-01',
      season_end: '2027-11-30',
    })
    .select('id')
    .single()
  if (error) throw error
  const seriesId = inserted.id

  // November 2027's Tuesdays: 2nd, 9th, 16th, 23rd, 30th — five in total.
  // Two cancelled dates, not one: with a single exception, "removed the row
  // the form asked for" and "removed some row of this series" are the same
  // observation. A second, untouched exception is what lets the assertions
  // below tell those apart — removeSeriesException filtering on series_id
  // alone, or deleting the wrong row, would still pass a single-exception
  // version of this test. The row under test (16 November) is deliberately
  // *not* the earliest of the two (9 November): a bug that deletes "the
  // earliest exception for this series" regardless of the requested date
  // would, if this test asked to remove the earliest one, delete the right
  // row by accident and the test would never notice.
  const { error: exceptionError } = await admin.from('event_series_exceptions').insert([
    { series_id: seriesId, cancelled_on: '2027-11-09' },
    { series_id: seriesId, cancelled_on: '2027-11-16' },
  ])
  if (exceptionError) throw exceptionError

  try {
    // Baseline: both seeded exceptions really do suppress an occurrence
    // each, so the counts below are meaningful and not just "the series was
    // always at that count".
    await page.goto('/agenda?mois=2027-11')
    await expect(page.getByText(title)).toHaveCount(3)

    await signIn(page, email)
    await page.goto(`/admin/agenda/series/${seriesId}`)
    const rowToRemove = page.locator('li').filter({ hasText: 'mardi 16 novembre 2027' })
    const rowToKeep = page.locator('li').filter({ hasText: 'mardi 9 novembre 2027' })
    await expect(rowToRemove).toBeVisible()
    await expect(rowToKeep).toBeVisible()

    // Scoped to the 16 November row specifically: with two "Retirer"
    // buttons on the page, an unscoped getByRole('button', { name:
    // 'Retirer' }) would resolve to whichever renders first, which is *not*
    // the row under test here — exactly the ambiguity this test exists to
    // rule out.
    // "Retirer" now confirms before restoring a cancelled session, the same
    // as both delete buttons on this page; accepting is what proves this is
    // the real removal, not just any click reaching the button.
    page.once('dialog', (dialog) => dialog.accept())
    await rowToRemove.getByRole('button', { name: 'Retirer' }).click()

    // Same redirect-to-self shape as addSeriesException: the URL doesn't
    // change, so the wait is on the list settling into its post-removal
    // state, not on navigation. Skipping this is exactly the race the
    // "cancelling a date" test above documents — an immediate goto() would
    // race the in-flight removal and could tear it down mid-flight.
    await expect(rowToRemove).toHaveCount(0)
    // The surviving exception must still be there, not just "something is
    // still there": this is the other half of the discrimination — a wrong
    // target would have left 16 November and removed 9 November instead.
    await expect(rowToKeep).toBeVisible()

    // The database, not just the screen: a row hidden by the UI but still
    // present would still pass a screen-only assertion. Checked by date,
    // not just by count, so a swap (deleted 9 Nov, kept 16 Nov) would fail
    // this even though the count alone would not distinguish it.
    const { data: remaining } = await admin
      .from('event_series_exceptions')
      .select('cancelled_on')
      .eq('series_id', seriesId)
    expect((remaining ?? []).map((r) => r.cancelled_on)).toEqual(['2027-11-09'])

    // The point of this test: this could not read exactly 4 — 16 November's
    // occurrence back, 9 November's still suppressed — unless the removal
    // targeted the requested row and no other. expandSeries honouring the
    // surviving exception is what keeps this from reading 5.
    await page.goto('/agenda?mois=2027-11')
    await expect(page.getByText(title)).toHaveCount(4)
  } finally {
    await admin.from('event_series').delete().eq('id', seriesId)
    await deletePublisher(publisherId)
  }
})

test('a publisher deletes a series and its cancelled dates go with it', async ({ page }) => {
  const email = `agenda-serie-suppression-${Date.now()}@example.test`
  const title = `Entraînement suppression ${Date.now()}`
  const publisherId = await createPublisher(email, PASSWORD)

  const { data: inserted, error } = await admin
    .from('event_series')
    .insert({
      title,
      category_slug: 'entrainement',
      visibility: 'public',
      place: '',
      excerpt: '',
      weekday: 3, // mercredi
      starts_time: '18:00',
      ends_time: '20:30',
      season_start: '2027-11-01',
      season_end: '2027-11-30',
    })
    .select('id')
    .single()
  if (error) throw error
  const seriesId = inserted.id

  const { error: exceptionError } = await admin
    .from('event_series_exceptions')
    .insert({ series_id: seriesId, cancelled_on: '2027-11-10' })
  if (exceptionError) throw exceptionError

  try {
    await signIn(page, email)
    await page.goto(`/admin/agenda/series/${seriesId}`)

    // The confirm() dialog names the series and warns its cancelled dates
    // go too; accepting it is what proves the button is the real delete.
    // Captured rather than asserted inside the handler: an assertion
    // failure thrown from a 'dialog' listener doesn't fail the test, it
    // just becomes an unhandled rejection.
    let dialogMessage = ''
    page.once('dialog', (dialog) => {
      dialogMessage = dialog.message()
      dialog.accept()
    })
    await page.getByRole('button', { name: 'Supprimer' }).click()

    await expect(page).toHaveURL(/\/admin\/agenda$/)
    expect(dialogMessage).toContain(title)
    expect(dialogMessage).toContain('dates annulées')
    await expect(page.getByText(title)).toHaveCount(0)

    // The database, not just the screen — for both the series row and,
    // separately, its exception row: the cascade is confirmed here rather
    // than assumed, since a foreign key without `on delete cascade` would
    // simply refuse the series delete instead of leaving an orphan.
    const { data: remainingSeries } = await admin
      .from('event_series')
      .select('id')
      .eq('id', seriesId)
    expect(remainingSeries ?? []).toHaveLength(0)

    const { data: remainingExceptions } = await admin
      .from('event_series_exceptions')
      .select('series_id, cancelled_on')
      .eq('series_id', seriesId)
    expect(remainingExceptions ?? []).toHaveLength(0)
  } finally {
    await admin.from('event_series').delete().eq('id', seriesId)
    await deletePublisher(publisherId)
  }
})

test('the homepage lists an upcoming public event and no training occurrence', async ({ page }) => {
  const seriesTitle = `Entraînement homepage ${STAMP}`
  const eventTitle = `Concours homepage ${STAMP}`
  const eventSlug = `agenda-homepage-${STAMP}`
  const today = new Date()

  // Seven days out, computed from milliseconds rather than setMonth/setDate
  // arithmetic — the FIXED_MONTH comment above warns that a fixture rolling
  // across a month boundary is exactly what starts failing near month-end;
  // millisecond arithmetic has no such edge. Far enough ahead that a slow
  // local build/start can't tip it into the past by the time the test runs,
  // and — because every other event and series fixture in this file sits in
  // 2027 — still the soonest public event in the table, so it survives
  // listUpcomingPublicEvents' limit of 3 instead of being pushed out by a
  // fixture dated further out.
  const soonInstant = new Date(today.getTime() + 7 * 86_400_000).toISOString()
  const seasonStart = today.toISOString().slice(0, 10)
  const seasonEnd = new Date(today.getTime() + 90 * 86_400_000).toISOString().slice(0, 10)

  const { error: eventError } = await admin.from('events').insert({
    slug: eventSlug,
    title: eventTitle,
    category_slug: 'concours',
    visibility: 'public',
    place: '',
    excerpt: '',
    starts_at: soonInstant,
  })
  if (eventError) throw eventError

  const { error: seriesError } = await admin.from('event_series').insert({
    title: seriesTitle,
    category_slug: 'entrainement',
    visibility: 'public',
    place: '',
    excerpt: '',
    weekday: 1,
    starts_time: '18:00',
    season_start: seasonStart,
    season_end: seasonEnd,
  })
  if (seriesError) throw seriesError

  try {
    await page.goto('/')
    await expect(page.getByText(eventTitle)).toBeVisible()
    // The rule the section exists to enforce: the weekly routine stays off
    // the homepage even though it is public and imminent.
    await expect(page.getByText(seriesTitle)).toHaveCount(0)
  } finally {
    await admin.from('events').delete().eq('slug', eventSlug)
    await admin.from('event_series').delete().eq('title', seriesTitle)
  }
})

test('saving an event with an unrecognised visibility is rejected, not coerced to brouillon', async ({
  page,
}) => {
  // Reproduces a replayed/tampered request: the form's own <select> only
  // ever offers the three valid values, so this exercises saveEvent's
  // server-side rejection directly, the same way the missing-start-time
  // test above bypasses the client-side `required` guard.
  const email = `agenda-visibilite-${Date.now()}@example.test`
  const title = `Visibilité invalide ${Date.now()}`
  const publisherId = await createPublisher(email, PASSWORD)

  try {
    await signIn(page, email)
    await page.goto('/admin/agenda/nouveau')

    await page.getByLabel('Titre').fill(title)
    await page.getByLabel('Date', { exact: true }).fill('2027-11-15')
    await page.getByLabel('Heure de début').fill('09:00')
    await page.getByLabel('Catégorie').selectOption('concours')

    await page.evaluate(() => {
      const select = document.querySelector('select[name="visibility"]')
      if (select instanceof HTMLSelectElement) {
        const option = document.createElement('option')
        option.value = 'pirate'
        option.textContent = 'pirate'
        select.appendChild(option)
        select.value = 'pirate'
      }
    })
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page.getByText('La visibilité est invalide.')).toBeVisible()
    await expect(page).toHaveURL(/\/admin\/agenda\/nouveau$/)

    const { data: rows } = await admin.from('events').select('id').eq('title', title)
    expect(rows ?? []).toHaveLength(0)
  } finally {
    await admin.from('events').delete().eq('title', title)
    await deletePublisher(publisherId)
  }
})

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
