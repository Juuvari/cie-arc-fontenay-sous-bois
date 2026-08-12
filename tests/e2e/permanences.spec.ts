import { test, expect } from '@playwright/test'
import {
  createApprovedMember,
  createPendingMember,
  deletePublisher,
} from './fixtures'
import { createClient } from '@supabase/supabase-js'

const PASSWORD = 'motdepasse-de-test-44'
const STAMP = Date.now()

const MEMBER_EMAIL = `permanences-membre-${STAMP}@example.test`
const MEMBER_NAME = `Membre Permanences ${STAMP}`
const SECOND_MEMBER_EMAIL = `permanences-second-${STAMP}@example.test`
const SECOND_MEMBER_NAME = `Second Permanences ${STAMP}`
const PENDING_EMAIL = `permanences-attente-${STAMP}@example.test`

// Deliberately does not contain the word "permanences": getByRole matches
// by substring, and the page's <h1> event title and the roster's own <h2>
// "Permanences" heading would otherwise both match a single query.
const EVENT_SLUG = `permanences-prix-${STAMP}`
const EVENT_TITLE = `Concours du printemps ${STAMP}`

// Fixed and clear of agenda.spec.ts's own fixtures (2027-01, 2027-05/06,
// 2027-09, 2027-11) so a concurrent run can't collide on the same rows.
const SESSION_DATE = '2027-03-20'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let memberId: string
let secondMemberId: string
let pendingId: string
let eventId: string
let sessionId: string

test.beforeAll(async () => {
  memberId = await createApprovedMember(MEMBER_EMAIL, PASSWORD, MEMBER_NAME)
  secondMemberId = await createApprovedMember(SECOND_MEMBER_EMAIL, PASSWORD, SECOND_MEMBER_NAME)
  pendingId = await createPendingMember(PENDING_EMAIL, PASSWORD)

  // visibility: 'public' is deliberate — a members-only parent would hide
  // the roster for the wrong reason (the event itself 404ing for a signed
  // out caller) and the leak test would pass without proving anything about
  // list_event_sessions()'s own grant.
  const { data: event, error: eventError } = await admin
    .from('events')
    .insert({
      slug: EVENT_SLUG,
      title: EVENT_TITLE,
      category_slug: 'concours',
      visibility: 'public',
      place: '',
      excerpt: '',
      starts_at: `${SESSION_DATE}T08:00:00Z`,
    })
    .select('id')
    .single()
  if (eventError) throw eventError
  eventId = event.id

  const { data: session, error: sessionError } = await admin
    .from('event_sessions')
    .insert({
      event_id: eventId,
      session_date: SESSION_DATE,
      slot: 'matin',
      target: 2,
    })
    .select('id')
    .single()
  if (sessionError) throw sessionError
  sessionId = session.id
})

test.afterAll(async () => {
  // Sessions and signups cascade from the event (event_sessions references
  // events on delete cascade; session_signups references event_sessions on
  // delete cascade) — deleting the event alone is enough.
  const { error } = await admin.from('events').delete().eq('id', eventId)
  if (error) throw error

  await deletePublisher(memberId)
  await deletePublisher(secondMemberId)
  await deletePublisher(pendingId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test.describe.serial('permanences roster', () => {
  test('a member signs up', async ({ page }) => {
    await signIn(page, MEMBER_EMAIL)
    await page.goto(`/agenda/${EVENT_SLUG}`)

    // Scoped to the roster's own <section>: the header's account menu also
    // renders the signed-in member's display name, so an unscoped
    // getByText(MEMBER_NAME) resolves to more than one element.
    const roster = page.locator('section[aria-labelledby="permanences"]')
    await expect(roster.getByRole('heading', { name: 'Permanences', exact: true })).toBeVisible()
    await roster.getByRole('button', { name: 'Je m’inscris' }).click()

    await expect(roster.getByText(MEMBER_NAME)).toBeVisible()
    await expect(roster.getByRole('button', { name: 'Me désinscrire' })).toBeVisible()
  })

  test('a member unsubscribes', async ({ page }) => {
    await signIn(page, MEMBER_EMAIL)
    await page.goto(`/agenda/${EVENT_SLUG}`)
    const roster = page.locator('section[aria-labelledby="permanences"]')

    await expect(roster.getByRole('button', { name: 'Me désinscrire' })).toBeVisible()
    await roster.getByRole('button', { name: 'Me désinscrire' }).click()

    await expect(roster.getByText(MEMBER_NAME)).toHaveCount(0)
    await expect(roster.getByRole('button', { name: 'Je m’inscris' })).toBeVisible()
  })

  test('a member cannot remove another', async ({ page }) => {
    // Seeded via the service role, not through the UI: this test is about
    // what the viewer's own render exposes, not about how a second member
    // signs up.
    const { error } = await admin
      .from('session_signups')
      .insert({ session_id: sessionId, profile_id: secondMemberId })
    if (error) throw error

    try {
      await signIn(page, MEMBER_EMAIL)
      await page.goto(`/agenda/${EVENT_SLUG}`)
      const roster = page.locator('section[aria-labelledby="permanences"]')

      await expect(roster.getByText(SECOND_MEMBER_NAME)).toBeVisible()
      // Every session renders exactly one form, acting only on the viewer's
      // own signup — never on a specific member's row. With the viewer not
      // signed up, that one control must read "Je m’inscris"; the only way
      // a "Me désinscrire" could appear here is if it targeted the second
      // member's signup instead of the viewer's.
      await expect(roster.getByRole('button', { name: 'Je m’inscris' })).toHaveCount(1)
      await expect(roster.getByRole('button', { name: 'Me désinscrire' })).toHaveCount(0)
    } finally {
      await admin
        .from('session_signups')
        .delete()
        .eq('session_id', sessionId)
        .eq('profile_id', secondMemberId)
    }
  })

  test('the leak test: a signed-out visitor sees no roster and no names', async ({ page }) => {
    const body = await (await page.request.get(`/agenda/${EVENT_SLUG}`)).text()
    expect(body).not.toContain('Permanences')
    expect(body).not.toContain(MEMBER_NAME)
    expect(body).not.toContain(SECOND_MEMBER_NAME)
  })

  test('a pending member sees nothing', async ({ page }) => {
    await signIn(page, PENDING_EMAIL)
    await page.goto(`/agenda/${EVENT_SLUG}`)

    await expect(page.getByRole('heading', { name: 'Permanences' })).toHaveCount(0)
  })

  test('a non-publisher reaching the admin permanences screen receives no registrant data', async ({
    page,
  }) => {
    // The guarantee this proves is `and public.is_publisher()` inside
    // list_session_registrations (0011_external_registration.sql) — the
    // admin layout's "Accès réservé" gate (app/admin/layout.tsx) hides the
    // page's markup for a non-publisher, but layout and page render in
    // parallel in the App Router, so the page's own RPC calls still run.
    // If the RPC's own gate were ever weakened — the WHERE clause dropped,
    // or the function re-granted to `authenticated` at large — this is the
    // test that would catch a visiting archer's contact details leaking
    // into a non-publisher's response body, independent of whatever the
    // layout happens to render.
    const REGISTRANT_EMAIL = `permanences-registrant-${STAMP}@example.test`
    const REGISTRANT_NAME = `Visiteuse Externe ${STAMP}`

    const { error: openError } = await admin
      .from('event_sessions')
      .update({ public_registration: true, public_capacity: 5 })
      .eq('id', sessionId)
    if (openError) throw openError

    const { error: registerError } = await admin.rpc('register_for_session', {
      p_session_id: sessionId,
      p_first_name: REGISTRANT_NAME,
      p_last_name: 'Test',
      p_email: REGISTRANT_EMAIL,
      p_phone: '0600000000',
      p_club: 'Club Externe',
    })
    if (registerError) throw registerError

    try {
      await signIn(page, MEMBER_EMAIL)
      const body = await (await page.request.get(`/admin/agenda/${eventId}/permanences`)).text()
      expect(body).not.toContain(REGISTRANT_EMAIL)
      expect(body).not.toContain(REGISTRANT_NAME)
      // Confirms the request actually reached the gated layout rather than
      // 404ing or redirecting somewhere that trivially contains no PII.
      expect(body).toContain('Accès réservé')
    } finally {
      await admin
        .from('event_sessions')
        .update({ public_registration: false, public_capacity: 0 })
        .eq('id', sessionId)
      // session_registrations cascades from event_sessions and is cleared
      // by test.afterAll deleting the event; nothing more to undo here.
    }
  })
})
