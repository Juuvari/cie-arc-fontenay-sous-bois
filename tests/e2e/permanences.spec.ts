import { test, expect } from '@playwright/test'
import {
  createApprovedMember,
  createPendingMember,
  createPublisher,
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

// Same French date format RosterEditor.tsx's formatSessionDate() produces
// (lib/sessions.ts), duplicated rather than imported: this file's other
// helpers all come from ./fixtures, never from app code, so the spec stays
// a black-box check of what a browser actually renders.
const BULK_DATE_FORMAT = new Intl.DateTimeFormat('fr-FR', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})

function frenchDate(sessionDate: string): string {
  return BULK_DATE_FORMAT.format(new Date(`${sessionDate}T00:00:00Z`))
}

test.describe.serial('bulk half-day configuration', () => {
  const BULK_PASSWORD = 'motdepasse-de-test-45'
  const BULK_EMAIL = `permanences-groupe-${STAMP}@example.test`
  const BULK_EVENT_SLUG = `permanences-groupe-${STAMP}`
  const BULK_EVENT_TITLE = `Championnat régional ${STAMP}`

  // Fixed and clear of both this file's own SESSION_DATE (2027-03-20) and
  // agenda.spec.ts's fixtures (2027-01, 2027-05/06, 2027-09, 2027-11), for
  // the same reason SESSION_DATE is: a concurrent run must not collide on
  // the same rows.
  const BULK_DATES = ['2027-04-05', '2027-04-06', '2027-04-07', '2027-04-08']
  const INITIAL_TARGET = 2
  const BULK_CAPACITY = 15
  const BULK_TARGET = 6

  let bulkPublisherId: string
  let bulkEventId: string

  function sessionCheckbox(page: import('@playwright/test').Page, sessionDate: string) {
    return page.getByRole('checkbox', {
      name: `Sélectionner ${frenchDate(sessionDate)}, Matin`,
    })
  }

  function sessionCard(page: import('@playwright/test').Page, sessionDate: string) {
    return page.getByRole('listitem').filter({ has: sessionCheckbox(page, sessionDate) })
  }

  function bulkForm(page: import('@playwright/test').Page) {
    // The only <form> on the screen with a field named applyTarget — every
    // per-session card has its own form, but none of those apply* checkboxes
    // belong to it, so this scoping is what keeps the bulk fields from
    // colliding with a session card's identically-named target/note/
    // publicRegistration/publicCapacity inputs.
    return page.locator('form').filter({ has: page.locator('input[name="applyTarget"]') })
  }

  test.beforeAll(async () => {
    bulkPublisherId = await createPublisher(BULK_EMAIL, BULK_PASSWORD)

    const { data: event, error: eventError } = await admin
      .from('events')
      .insert({
        slug: BULK_EVENT_SLUG,
        title: BULK_EVENT_TITLE,
        category_slug: 'concours',
        // 'membres', not 'public': the original describe block above needs
        // 'public' for a specific reason its own comment gives (a
        // members-only parent would hide the roster for the wrong reason —
        // the event itself 404ing for a signed-out caller — and the leak
        // test would pass without proving anything about
        // list_event_sessions()'s own grant). Nothing in this block tests
        // signed-out or public-agenda visibility; the screen under test is
        // /admin/agenda/[id]/permanences, reachable by id regardless of
        // visibility. 'membres' keeps this fixture off the live public
        // agenda and homepage for the run's duration.
        visibility: 'membres',
        place: '',
        excerpt: '',
        starts_at: `${BULK_DATES[0]}T08:00:00Z`,
      })
      .select('id')
      .single()
    if (eventError) throw eventError
    bulkEventId = event.id

    const { error: sessionsError } = await admin.from('event_sessions').insert(
      BULK_DATES.map((sessionDate) => ({
        event_id: bulkEventId,
        session_date: sessionDate,
        slot: 'matin',
        target: INITIAL_TARGET,
      })),
    )
    if (sessionsError) throw sessionsError
  })

  test.afterAll(async () => {
    // event_sessions cascades from events (on delete cascade), same as the
    // describe block above — deleting the event alone is enough. This is
    // the teardown gallery.spec.ts's own album is still missing; this suite
    // must not add a second copy of that debt.
    const { error } = await admin.from('events').delete().eq('id', bulkEventId)
    if (error) throw error

    await deletePublisher(bulkPublisherId)
  })

  async function signInBulk(page: import('@playwright/test').Page) {
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(BULK_EMAIL)
    await page.getByLabel('Mot de passe').fill(BULK_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)
  }

  test('applying a setting to every ticked half-day updates all four', async ({ page }) => {
    await signInBulk(page)
    await page.goto(`/admin/agenda/${bulkEventId}/permanences`)

    const form = bulkForm(page)
    // All four half-days start selected (RosterEditor.tsx tracks exclusions,
    // not selections, so anything freshly loaded is ticked by default).
    const applyButton = form.getByRole('button', {
      name: 'Appliquer aux 4 demi-journées cochées',
    })
    await expect(applyButton).toBeVisible()

    // getByLabel, not a CSS `input[name]` selector, is what actually proves
    // each control has a distinct accessible name — the bug this bulk bar
    // shipped with was that every setting's checkbox and its "appliquer"
    // twin shared one <label>, so only the FIRST labelable descendant of
    // each pair had a name at all. A CSS selector would pass on that broken
    // markup just as readily as on the fix; getByLabel cannot.
    // exact: true throughout — getByLabel's default substring match would
    // otherwise let 'Places' match the "Appliquer Places" checkbox's own
    // (sr-only-suffixed) accessible name too, defeating the point of
    // giving the two controls distinct names in the first place.
    await form.getByLabel('Appliquer Places', { exact: true }).check()
    await form.getByLabel('Places', { exact: true }).fill(String(BULK_CAPACITY))
    await form.getByLabel('Appliquer Ouvert au public', { exact: true }).check()
    await form.getByLabel('Ouvert au public', { exact: true }).check()

    await applyButton.click()
    await expect(form.getByRole('status')).toBeVisible()

    await page.reload()

    for (const sessionDate of BULK_DATES) {
      const card = sessionCard(page, sessionDate)
      await expect(card.locator('input[name="publicCapacity"]')).toHaveValue(
        String(BULK_CAPACITY),
      )
      await expect(card.locator('input[name="publicRegistration"]')).toBeChecked()
    }
  })

  test('an unticked half-day keeps its previous value while the rest take the new one', async ({
    page,
  }) => {
    await signInBulk(page)
    await page.goto(`/admin/agenda/${bulkEventId}/permanences`)

    const untouchedDate = BULK_DATES[1]
    await sessionCheckbox(page, untouchedDate).uncheck()

    const form = bulkForm(page)
    const applyButton = form.getByRole('button', {
      name: 'Appliquer aux 3 demi-journées cochées',
    })
    await expect(applyButton).toBeVisible()

    await form.getByLabel('Appliquer Personnes', { exact: true }).check()
    await form.getByLabel('Personnes', { exact: true }).fill(String(BULK_TARGET))

    await applyButton.click()
    await expect(form.getByRole('status')).toBeVisible()

    await page.reload()

    // The point of the checkboxes: a half-day nobody ticks is left
    // byte-for-byte alone. Case 1 alone would pass on a version that
    // ignores the selection entirely and writes every session regardless.
    await expect(sessionCard(page, untouchedDate).locator('input[name="target"]')).toHaveValue(
      String(INITIAL_TARGET),
    )

    for (const sessionDate of BULK_DATES.filter((date) => date !== untouchedDate)) {
      await expect(sessionCard(page, sessionDate).locator('input[name="target"]')).toHaveValue(
        String(BULK_TARGET),
      )
    }
  })

  test('"Tout décocher" drops the selection to zero and the apply button reads the singular', async ({
    page,
  }) => {
    // tests/unit/roster-editor.test.tsx is renderToStaticMarkup throughout,
    // so it can never reach zero selected — every session is ticked on
    // first render by design, and nothing there can click a button. This is
    // the only route to a zero-selection, and the only place anywhere that
    // exercises the singular-at-zero rule commit fec0a8a exists for
    // ("Appliquer aux 0 demi-journée cochée", not "demi-journées cochées" —
    // French takes the singular at zero).
    await signInBulk(page)
    await page.goto(`/admin/agenda/${bulkEventId}/permanences`)

    await page.getByRole('button', { name: 'Tout décocher' }).click()

    const form = bulkForm(page)
    const applyButton = form.getByRole('button', {
      name: 'Appliquer aux 0 demi-journée cochée',
    })
    await expect(applyButton).toBeVisible()
    await expect(applyButton).toBeDisabled()
  })
})
