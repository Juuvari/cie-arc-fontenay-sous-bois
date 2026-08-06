import { test, expect } from '@playwright/test'
import { createApprovedMember, deletePublisher } from './fixtures'
import { createClient } from '@supabase/supabase-js'

const PASSWORD = 'motdepasse-de-test-42'
const MEMBER_EMAIL = `agenda-membre-${Date.now()}@example.test`
const STAMP = Date.now()
const PUBLIC_SLUG = `agenda-public-${STAMP}`
const MEMBERS_SLUG = `agenda-membres-${STAMP}`
const MEMBERS_TITLE = `Réunion confidentielle ${STAMP}`
const SPANNING_SLUG = `agenda-prix-general-${STAMP}`
const SPANNING_TITLE = `Prix général ${STAMP}`

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let memberId: string

// Slugs carry a timestamp and both rows are deleted afterwards: gallery.spec
// and publishing.spec leave fixed-slug fixtures behind, so a second local run
// without `npx supabase db reset` fails on duplicates. Do not add to that.
test.beforeAll(async () => {
  memberId = await createApprovedMember(MEMBER_EMAIL, PASSWORD, 'Membre Agenda')
  const soon = new Date(Date.now() + 7 * 86_400_000).toISOString()
  await admin.from('events').insert([
    {
      slug: PUBLIC_SLUG,
      title: `Concours ouvert ${STAMP}`,
      category_slug: 'concours',
      visibility: 'public',
      place: 'Stade Le Tiec',
      starts_at: soon,
    },
    {
      slug: MEMBERS_SLUG,
      title: MEMBERS_TITLE,
      category_slug: 'vie_de_la_compagnie',
      visibility: 'membres',
      // Explicit even though it would default to '': a batched insert()
      // computes its columns from the union of keys across every row in the
      // array, and a row missing a key a sibling row has gets an explicit
      // SQL null for that column instead of falling back to the table
      // default — this row sits next to two rows that do set `place`, and
      // without this it fails events_place check with a not-null violation.
      place: '',
      starts_at: soon,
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
      starts_at: '2027-05-15T08:00:00Z',
      ends_at: '2027-06-15T18:00:00Z',
    },
  ])
})

test.afterAll(async () => {
  await admin.from('events').delete().in('slug', [PUBLIC_SLUG, MEMBERS_SLUG, SPANNING_SLUG])
  await deletePublisher(memberId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  // Waiting for the redirect is what proves the Set-Cookie landed; without
  // it the next navigation can race the cookie write and arrive signed out.
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test('a visitor sees public events on the agenda', async ({ page }) => {
  await page.goto('/agenda')
  await expect(page.getByText(`Concours ouvert ${STAMP}`)).toBeVisible()
})

test("a members-only event is absent from an anonymous visitor's response body", async ({
  page,
}) => {
  // Asserted against the raw body, not the DOM. Cycle 1 proved data can sit
  // in the flight payload while the screen shows nothing, so a getByText
  // assertion cannot see this class of leak.
  const list = await page.request.get('/agenda')
  expect(await list.text()).not.toContain(MEMBERS_TITLE)

  const detail = await page.request.get(`/agenda/${MEMBERS_SLUG}`)
  expect(detail.status()).toBe(404)
})

test('an approved member sees the members-only event and can open it', async ({ page }) => {
  await signIn(page, MEMBER_EMAIL)

  await page.goto('/espace-membres/agenda')
  await expect(page.getByText(MEMBERS_TITLE)).toBeVisible()

  await page.goto(`/agenda/${MEMBERS_SLUG}`)
  await expect(page.getByRole('heading', { name: MEMBERS_TITLE })).toBeVisible()
})

test('the grid view renders and month navigation works', async ({ page }) => {
  await page.goto('/agenda?vue=grille')
  await expect(page.locator('table')).toBeVisible()

  await page.goto('/agenda?vue=grille&mois=2026-09')
  await expect(page.getByText('septembre 2026')).toBeVisible()
})

test('a malformed month parameter falls back instead of erroring', async ({ page }) => {
  const response = await page.request.get('/agenda?mois=septembre')
  expect(response.status()).toBe(200)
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
