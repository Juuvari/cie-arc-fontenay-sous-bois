import { test, expect } from '@playwright/test'
import { createPublisher, deletePublisher } from './fixtures'
import { createClient } from '@supabase/supabase-js'

/**
 * Item 1 of the final whole-branch review: the archer who takes the LAST
 * place used to see no confirmation at all. RegistrationForm held the
 * confirmation in its own useActionState, but PublicRegistration only
 * mounted RegistrationForm while `!full` — so the very submit that flipped
 * the session to full also unmounted the component holding her
 * confirmation. See components/agenda/PublicRegistration.tsx.
 *
 * This has to happen through the UI form, not the service-role RPC:
 * inscription-externe.spec.ts's "places run out" test seeds its second
 * archer with admin.rpc('register_for_session', …) specifically because a
 * server-side insert never mounts RegistrationForm, never touches
 * useActionState, and so could never have caught this. That file's own
 * comment marks the seam.
 *
 * Isolated into its own file, its own fake x-forwarded-for, for one reason:
 * registration-actions.ts falls back to ip = 'inconnu' whenever the request
 * carries no x-forwarded-for header, and a local `next start` (no proxy in
 * front of it) never sets one — so every UI registration submission in this
 * whole e2e suite normally shares ONE rate-limit bucket, 5 per hour
 * (lib/registration-rate-limit.ts). inscription-externe.spec.ts already
 * spends 2 of those 5 slots (and runs a second time under a CI retry,
 * spending up to 4). A third submission in that same file risks tipping the
 * shared bucket over, so this file sends its own x-forwarded-for and gets
 * its own bucket instead of competing for the shared one.
 */

const PASSWORD = 'motdepasse-de-test-61'
const STAMP = Date.now()

const PUBLISHER_EMAIL = `inscription-derniere-place-editrice-${STAMP}@example.test`
const EVENT_SLUG = `journee-derniere-place-${STAMP}`
const EVENT_TITLE = `Journée dernière place ${STAMP}`

const OPEN_DATE = '2027-02-20'
const OPEN_SLOT = 'matin'
const OPEN_LABEL = 'samedi 20 février 2027'

const FIRST_ARCHER_FIRST_NAME = 'Camille'
const FIRST_ARCHER_LAST_NAME = `Premiere ${STAMP}`
const FIRST_ARCHER_EMAIL = `inscription-derniere-place-archer1-${STAMP}@example.test`
const FIRST_ARCHER_PHONE = '0600000011'
const FIRST_ARCHER_CLUB = `Club Premiere ${STAMP}`

const LAST_ARCHER_FIRST_NAME = 'Denis'
const LAST_ARCHER_LAST_NAME = `Derniere ${STAMP}`
const LAST_ARCHER_EMAIL = `inscription-derniere-place-archer2-${STAMP}@example.test`
const LAST_ARCHER_PHONE = '0600000012'
const LAST_ARCHER_CLUB = `Club Derniere ${STAMP}`

// A fake, non-shared IP so this file's UI submissions land in a rate-limit
// bucket of their own — see the file-level comment above.
const FAKE_IP = '203.0.113.77'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false } },
)

let publisherId: string
let eventId: string
let openSessionId: string

test.beforeAll(async () => {
  publisherId = await createPublisher(PUBLISHER_EMAIL, PASSWORD)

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

  // Capacity 2, one place already taken directly (not the archer under
  // test — she registers through the UI below, taking the second and last
  // place).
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

  const { data, error } = await admin.rpc('register_for_session', {
    p_session_id: openSessionId,
    p_first_name: FIRST_ARCHER_FIRST_NAME,
    p_last_name: FIRST_ARCHER_LAST_NAME,
    p_email: FIRST_ARCHER_EMAIL,
    p_phone: FIRST_ARCHER_PHONE,
    p_club: FIRST_ARCHER_CLUB,
  })
  if (error) throw error
  expect(data.result).toBe('ok')
})

test.afterAll(async () => {
  const { error } = await admin.from('events').delete().eq('id', eventId)
  if (error) throw error

  await deletePublisher(publisherId)
})

test('the archer who takes the last place, through the form, still sees her confirmation', async ({
  browser,
}) => {
  const context = await browser.newContext({
    extraHTTPHeaders: { 'x-forwarded-for': FAKE_IP },
  })
  const page = await context.newPage()

  await page.goto(`/agenda/${EVENT_SLUG}`)
  const inscription = page.locator('section[aria-labelledby="inscription"]')

  await expect(inscription.getByText('1 place restante')).toBeVisible()

  await inscription.getByLabel('Prénom').fill(LAST_ARCHER_FIRST_NAME)
  await inscription.getByLabel('Nom', { exact: true }).fill(LAST_ARCHER_LAST_NAME)
  await inscription.getByLabel('Adresse e-mail').fill(LAST_ARCHER_EMAIL)
  await inscription.getByLabel('Téléphone').fill(LAST_ARCHER_PHONE)
  await inscription.getByLabel('Compagnie / club').fill(LAST_ARCHER_CLUB)
  await inscription.getByRole('button', { name: 'Je m’inscris' }).click()

  // The regression: this used to disappear the instant the server re-render
  // (triggered by this very submit's revalidatePath) flipped the session to
  // full. It must still be on screen, with the real date and slot, after
  // the round trip completes.
  const confirmation = inscription.getByRole('status')
  await expect(confirmation).toBeVisible()
  await expect(confirmation).toContainText(OPEN_LABEL)
  await expect(confirmation).toContainText('Matin')

  // And the session now correctly reads as full — but that must not have
  // cost the archer her own confirmation above.
  await expect(inscription.getByText('Complet')).toBeVisible()
  await expect(inscription.getByRole('button', { name: 'Je m’inscris' })).toHaveCount(0)

  await context.close()
})
