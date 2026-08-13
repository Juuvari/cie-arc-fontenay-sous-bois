import { test, expect } from '@playwright/test'
import { createApprovedMember, createPublisher, deletePublisher } from './fixtures'
import { createClient } from '@supabase/supabase-js'

const PASSWORD = 'motdepasse-de-test-61'
const STAMP = Date.now()

const MEMBER_EMAIL = `inscription-externe-membre-${STAMP}@example.test`
const MEMBER_NAME = `Membre Externe ${STAMP}`
const PUBLISHER_EMAIL = `inscription-externe-editrice-${STAMP}@example.test`

// Avoids the literal words "Inscription" and "Permanences": both are <h2>
// headings on the page under test, and a title containing either would
// make getByRole('heading', { name }) ambiguous — same rationale as
// permanences.spec.ts's own EVENT_SLUG comment.
const EVENT_SLUG = `journee-portes-ouvertes-${STAMP}`
const EVENT_TITLE = `Journée portes ouvertes ${STAMP}`

// Both Saturdays, clear of every other spec's fixed dates (agenda.spec.ts:
// 2027-01, 2027-05/06, 2027-09, 2027-11; permanences.spec.ts: 2027-03-20).
// The weekday matters here specifically: assertion 1 checks the confirmation
// names the date as "samedi …".
const OPEN_DATE = '2027-02-06'
const OPEN_SLOT = 'matin'
const OPEN_LABEL = 'samedi 6 février 2027'
// Left at its defaults (public_registration = false), standing in for one of
// the club's non-prix-général permanences — range gardening, for instance.
const CLOSED_DATE = '2027-02-13'
const CLOSED_SLOT = 'apres_midi'
const CLOSED_LABEL = 'samedi 13 février 2027'

const ARCHER1_FIRST_NAME = 'Aline'
const ARCHER1_LAST_NAME = `Voisine ${STAMP}`
const ARCHER1_EMAIL = `inscription-externe-archer1-${STAMP}@example.test`
const ARCHER1_PHONE = '0600000001'
const ARCHER1_CLUB = `Club Voisin ${STAMP}`
// Same address, different capitalisation — session_registrations_one_per_email_idx
// is a case-insensitive unique index (lower(email)), so this must still be
// refused as a duplicate.
const ARCHER1_EMAIL_DUPLICATE = ARCHER1_EMAIL.toUpperCase()

const ARCHER2_FIRST_NAME = 'Bruno'
const ARCHER2_LAST_NAME = `Second ${STAMP}`
const ARCHER2_EMAIL = `inscription-externe-archer2-${STAMP}@example.test`
const ARCHER2_PHONE = '0600000002'
const ARCHER2_CLUB = `Club Second ${STAMP}`

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let memberId: string
let publisherId: string
let eventId: string
let openSessionId: string
let closedSessionId: string

test.beforeAll(async () => {
  memberId = await createApprovedMember(MEMBER_EMAIL, PASSWORD, MEMBER_NAME)
  publisherId = await createPublisher(PUBLISHER_EMAIL, PASSWORD)

  // visibility: 'public', same rationale as permanences.spec.ts — a
  // members-only parent would hide the block for the wrong reason (the
  // event itself 404ing for a signed-out caller).
  const { data: event, error: eventError } = await admin
    .from('events')
    .insert({
      slug: EVENT_SLUG,
      title: EVENT_TITLE,
      category_slug: 'concours',
      visibility: 'public',
      place: '',
      excerpt: '',
      starts_at: `${OPEN_DATE}T08:00:00Z`,
    })
    .select('id')
    .single()
  if (eventError) throw eventError
  eventId = event.id

  const { data: openSession, error: openError } = await admin
    .from('event_sessions')
    .insert({
      event_id: eventId,
      session_date: OPEN_DATE,
      slot: OPEN_SLOT,
      target: 1,
      public_registration: true,
      public_capacity: 2,
    })
    .select('id')
    .single()
  if (openError) throw openError
  openSessionId = openSession.id

  // Left at its column defaults on purpose — the guard under test.
  const { data: closedSession, error: closedError } = await admin
    .from('event_sessions')
    .insert({
      event_id: eventId,
      session_date: CLOSED_DATE,
      slot: CLOSED_SLOT,
      target: 2,
    })
    .select('id')
    .single()
  if (closedError) throw closedError
  closedSessionId = closedSession.id

  // A member on the closed (gardening) session's own roster, so the leak
  // test has a real display name to prove absent — not a name borrowed from
  // another spec's fixtures.
  const { error: signupError } = await admin
    .from('session_signups')
    .insert({ session_id: closedSessionId, profile_id: memberId })
  if (signupError) throw signupError
})

test.afterAll(async () => {
  // event_sessions cascades from events; session_signups and
  // session_registrations both cascade from event_sessions — deleting the
  // event alone clears every row this file created.
  const { error } = await admin.from('events').delete().eq('id', eventId)
  if (error) throw error

  await deletePublisher(memberId)
  await deletePublisher(publisherId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test.describe.serial('inscription externe', () => {
  test('an anonymous visitor registers', async ({ page }) => {
    await page.goto(`/agenda/${EVENT_SLUG}`)
    const inscription = page.locator('section[aria-labelledby="inscription"]')

    await expect(inscription.getByRole('heading', { name: 'Inscription', exact: true })).toBeVisible()

    await inscription.getByLabel('Prénom').fill(ARCHER1_FIRST_NAME)
    await inscription.getByLabel('Nom', { exact: true }).fill(ARCHER1_LAST_NAME)
    await inscription.getByLabel('Adresse e-mail').fill(ARCHER1_EMAIL)
    await inscription.getByLabel('Téléphone').fill(ARCHER1_PHONE)
    await inscription.getByLabel('Compagnie / club').fill(ARCHER1_CLUB)
    await inscription.getByRole('button', { name: 'Je m’inscris' }).click()

    const confirmation = inscription.getByRole('status')
    await expect(confirmation).toBeVisible()
    await expect(confirmation).toContainText(OPEN_LABEL)
    await expect(confirmation).toContainText('Matin')
  })

  test('the same email twice is refused', async ({ page }) => {
    // A fresh page — the previous test's form is already replaced by its
    // own confirmation message in that page instance. Still 1 of 2 places
    // taken here, so this exercises the duplicate-email path rather than
    // register_for_session's 'complet' short-circuit (context note 6).
    await page.goto(`/agenda/${EVENT_SLUG}`)
    const inscription = page.locator('section[aria-labelledby="inscription"]')

    await inscription.getByLabel('Prénom').fill(ARCHER1_FIRST_NAME)
    await inscription.getByLabel('Nom', { exact: true }).fill(ARCHER1_LAST_NAME)
    await inscription.getByLabel('Adresse e-mail').fill(ARCHER1_EMAIL_DUPLICATE)
    await inscription.getByLabel('Téléphone').fill(ARCHER1_PHONE)
    await inscription.getByLabel('Compagnie / club').fill(ARCHER1_CLUB)
    await inscription.getByRole('button', { name: 'Je m’inscris' }).click()

    const alert = inscription.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toContainText('déjà inscrit')
  })

  test('a session left at the defaults offers no form', async ({ page }) => {
    await page.goto(`/agenda/${EVENT_SLUG}`)
    const inscription = page.locator('section[aria-labelledby="inscription"]')

    // The guard for the club's range-gardening permanences: a session never
    // opened to the public must not appear under Inscription at all.
    await expect(inscription.getByText(CLOSED_LABEL)).toHaveCount(0)
    await expect(inscription.getByRole('button', { name: 'Je m’inscris' })).toHaveCount(1)
  })

  test('places run out', async ({ page }) => {
    // Seeded directly, the same way permanences.spec.ts seeds a second
    // member's signup — this step is about the capacity state the page
    // renders, not about a second archer's own submit experience, which
    // the first test already covers. Also keeps this file's total UI form
    // submissions at 2 per run, comfortably under registration-rate-limit's
    // 5-per-hour cap now that step 5 runs this whole file a second time
    // against the same (locally unproxied, so identical) caller IP.
    const { data, error } = await admin.rpc('register_for_session', {
      p_session_id: openSessionId,
      p_first_name: ARCHER2_FIRST_NAME,
      p_last_name: ARCHER2_LAST_NAME,
      p_email: ARCHER2_EMAIL,
      p_phone: ARCHER2_PHONE,
      p_club: ARCHER2_CLUB,
    })
    if (error) throw error
    expect(data.result).toBe('ok')

    await page.goto(`/agenda/${EVENT_SLUG}`)
    const inscription = page.locator('section[aria-labelledby="inscription"]')

    await expect(inscription.getByText('Complet')).toBeVisible()
    await expect(inscription.getByRole('button', { name: 'Je m’inscris' })).toHaveCount(0)
  })

  test('the leak test: a signed-out visitor sees no roster and no names', async ({ page }) => {
    const body = await (await page.request.get(`/agenda/${EVENT_SLUG}`)).text()
    expect(body).not.toContain('Permanences')
    expect(body).not.toContain(MEMBER_NAME)
  })

  test('a publisher sees the registrant', async ({ page }) => {
    await signIn(page, PUBLISHER_EMAIL)
    await page.goto(`/admin/agenda/${eventId}/permanences`)

    await expect(page.getByText(ARCHER1_EMAIL)).toBeVisible()
    await expect(page.getByText(ARCHER1_CLUB)).toBeVisible()
  })
})
