import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { createPublisher, deletePublisher } from './fixtures'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const ADMIN_EMAIL = `mgmt-admin-${Date.now()}@example.test`
const PENDING_EMAIL = `mgmt-pending-${Date.now()}@example.test`
const PASSWORD = 'motdepasse-de-test-42'
const created: string[] = []

async function mk(email: string, status: string, role: string, name: string) {
  const { data, error } = await admin.auth.admin.createUser({
    email, password: PASSWORD, email_confirm: true,
  })
  if (error) throw error
  await admin.from('profiles')
    .update({ status, role, display_name: name, signup_message: 'Licence 123456.' })
    .eq('id', data.user.id)
  created.push(data.user.id)
  return data.user.id
}

test.beforeAll(async () => {
  await mk(ADMIN_EMAIL, 'approved', 'admin', 'Admin Test')
  await mk(PENDING_EMAIL, 'pending', 'member', 'Postulant Test')
})

test.afterAll(async () => {
  for (const id of created) await admin.auth.admin.deleteUser(id)
})

test.describe('as the club admin', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(ADMIN_EMAIL)
    await page.getByLabel('Mot de passe').fill(PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)
  })

  test('a pending request appears with its introduction and can be approved', async ({ page }) => {
    await page.goto('/admin/membres')

    const card = page.getByRole('article').filter({ hasText: 'Postulant Test' })
    await expect(card).toBeVisible()
    await expect(card).toContainText('Licence 123456.')

    await card.getByRole('button', { name: 'Approuver' }).click()
    await expect(page.getByRole('status')).toContainText(/approuvé/i)

    await page.reload()
    await expect(page.getByRole('article').filter({ hasText: 'Postulant Test' })).toHaveCount(0)
    await expect(page.getByRole('row').filter({ hasText: 'Postulant Test' })).toBeVisible()
  })

  test('the pending count in the nav reflects reality', async ({ page }) => {
    // Self-contained: count the pending profiles with the service-role
    // client at this exact moment rather than assuming what earlier tests
    // left behind. This project's e2e specs are not run in isolation from
    // each other (gallery.spec.ts / publishing.spec.ts share this
    // non-idempotency), and the previous test may or may not have already
    // approved PENDING_EMAIL depending on execution order.
    await mk(`mgmt-extra-${Date.now()}@example.test`, 'pending', 'member', 'Autre Postulant')

    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('status', 'pending')

    await page.goto('/admin/membres')
    await expect(page.getByRole('link', { name: new RegExp(`Membres \\(${count}\\)`) })).toBeVisible()
  })

  test('an admin cannot demote themselves when they are the last admin', async ({ page }) => {
    await page.goto('/admin/membres')

    const row = page.getByRole('row').filter({ hasText: 'Admin Test' })
    await row.getByLabel(/Rôle de/).selectOption('member')

    // Next's own route announcer carries role="alert" too (id
    // __next-route-announcer__), a collision already hit twice elsewhere in
    // this project's e2e suite (see tests/e2e/password-reset.spec.ts) —
    // filter by content rather than asserting on the bare role.
    await expect(
      page.getByRole('alert').filter({ hasText: /sans administrateur/i }),
    ).toBeVisible()

    await page.reload()
    await expect(page.getByRole('row').filter({ hasText: 'Admin Test' })).toContainText('admin')
  })

  test('refusing a pending applicant actually deletes the account, not just hides it', async ({ page }) => {
    const name = 'Refuse Moi'
    const id = await mk(`mgmt-refuse-${Date.now()}@example.test`, 'pending', 'member', name)

    await page.goto('/admin/membres')
    const card = page.getByRole('article').filter({ hasText: name })
    await card.getByRole('button', { name: 'Refuser' }).click()

    // Refuser destroys a real account irrecoverably, exactly like
    // MemberTable's "Supprimer définitivement" — it must not fire on one
    // click. Confirming names the applicant and reports what happened.
    await expect(card.getByText(new RegExp(`Refuser définitivement la demande de ${name}`))).toBeVisible()
    await card.getByRole('button', { name: 'Confirmer' }).click()

    await expect(
      page.getByRole('status').filter({ hasText: /refusée/i }),
    ).toBeVisible()
    await expect(page.getByRole('article').filter({ hasText: name })).toHaveCount(0)

    // The point of this test: the applicant's auth.users row is really
    // gone, not merely hidden from the list.
    const { data, error } = await admin.auth.admin.getUserById(id)
    expect(data?.user ?? null).toBeNull()
    expect(error).not.toBeNull()
  })

  test('refusing the LAST pending applicant still reports what happened', async ({ page }) => {
    // The empty-list branch used to be an early return placed above the
    // status and error lines, so refusing the only pending applicant
    // unmounted the very message the action had just set. The admin saw
    // "Aucune demande en attente." and nothing else. It matters most on
    // failure: deleteMember suspends before it deletes, so a failed delete
    // still empties the list, and the "suspendu mais pas supprimé" warning
    // would vanish with it — leaving the applicant in limbo and the admin
    // believing the refusal completed.
    //
    // Made deterministic by clearing every other pending applicant first:
    // this assertion only means anything when the list genuinely empties.
    const { data: others } = await admin
      .from('profiles')
      .select('id')
      .eq('status', 'pending')
    for (const other of others ?? []) {
      await admin.auth.admin.deleteUser(other.id)
    }

    const name = 'Dernier Postulant'
    const id = await mk(`mgmt-dernier-${Date.now()}@example.test`, 'pending', 'member', name)

    await page.goto('/admin/membres')
    const card = page.getByRole('article').filter({ hasText: name })
    await card.getByRole('button', { name: 'Refuser' }).click()
    await card.getByRole('button', { name: 'Confirmer' }).click()

    await expect(page.getByRole('status').filter({ hasText: /refusée/i })).toBeVisible()
    await expect(page.getByText('Aucune demande en attente.')).toBeVisible()

    const { data } = await admin.auth.admin.getUserById(id)
    expect(data?.user ?? null).toBeNull()
  })

  test('suspending then reinstating a member round-trips through the database', async ({ page }) => {
    const name = 'Rondelle Test'
    await mk(`mgmt-roundtrip-${Date.now()}@example.test`, 'approved', 'member', name)

    await page.goto('/admin/membres')
    const row = page.getByRole('row').filter({ hasText: name })
    await expect(row).toContainText('actif')

    // Wait for the row itself to change rather than reloading straight after
    // the click. click() resolves when the event dispatches, not when the
    // server action commits, so an immediate reload races the write — this
    // test failed 3 times in 9 runs that way. The action calls
    // revalidatePath, so the row updates in place; toContainText retries
    // until it does.
    await row.getByRole('button', { name: 'Suspendre' }).click()
    await expect(row).toContainText('suspendu')

    await row.getByRole('button', { name: 'Réintégrer' }).click()
    await expect(row).toContainText('actif')

    // Only now reload, to prove the round-trip is in the database and not
    // merely in the rendered payload.
    await page.reload()
    await expect(page.getByRole('row').filter({ hasText: name })).toContainText('actif')
  })

  test('an admin can award a title and it reaches the database', async ({ page }) => {
    const name = 'Titre Test'
    const id = await mk(`mgmt-titre-${Date.now()}@example.test`, 'approved', 'member', name)

    await page.goto('/admin/membres')
    const row = page.getByRole('row').filter({ hasText: name })
    await row.getByLabel(new RegExp(`Titre de ${name}`)).selectOption('roy')

    // Not `toContainText('Roy')`: the <select>'s own option list always
    // contains that text, selected or not, so that assertion never actually
    // waits for the server action to commit — it raced ahead of the write
    // and read back a stale `null` even though the click had "succeeded".
    // "actuellement Roy" only appears once set_member_titles has run and
    // revalidatePath has re-rendered the row with the committed value.
    await expect(row).toContainText('actuellement Roy')

    const { data } = await admin.from('profiles').select('titre').eq('id', id).single()
    expect(data?.titre).toBe('roy')

    // set_member_titles writes both columns in one statement. Changing the
    // Fonction select must resend the Titre select's current value, read
    // from the row's own data — otherwise awarding a bureau role silently
    // strips a tradition title that, for this club, was earned by winning a
    // shoot. Proven here by changing bureau_role after titre is already set
    // and confirming titre survives the round trip, not just asserted by
    // reading the component's source.
    await row.getByLabel(new RegExp(`Fonction de ${name}`)).selectOption('capitaine')
    await expect(row).toContainText('actuellement Capitaine')

    const { data: after } = await admin
      .from('profiles')
      .select('bureau_role, titre')
      .eq('id', id)
      .single()
    expect(after?.bureau_role).toBe('capitaine')
    expect(after?.titre).toBe('roy')
  })
})

test.describe('the delete action itself, invoked directly rather than through the UI', () => {
  test('an author cannot delete a member by calling the server action directly', async ({ page }) => {
    // React Flight's calling convention for Server Actions is a real, stable
    // HTTP endpoint — a POST to the page's own URL carrying a `Next-Action`
    // header naming the function and a JSON-encoded argument array as the
    // body. It is reachable with a bare fetch() call, with no button, no
    // confirmation dialog and no disabled state in the way. This is exactly
    // what the review meant by "invoking the server action directly": the
    // authorisation has to hold at that HTTP boundary, not just behind the
    // rendered buttons — because is_admin() is checked inside deleteMember
    // and the RPCs it calls, not by anything client-side.
    //
    // The action's id is a build-specific hash, so it is discovered here
    // (from a real admin click) rather than hardcoded — a hardcoded id
    // would silently stop testing anything the moment the build changes it.
    await page.addInitScript(() => {
      // @ts-expect-error test-only instrumentation on window
      window.__capturedActions = []
      const originalFetch = window.fetch
      window.fetch = async (...args: Parameters<typeof fetch>) => {
        const [, init] = args
        try {
          if (init && typeof init.body === 'string' && init.headers) {
            const headers = init.headers as Headers | Record<string, string>
            const entries = 'entries' in headers && typeof headers.entries === 'function'
              ? Array.from((headers as Headers).entries())
              : Object.entries(headers as Record<string, string>)
            const match = entries.find(([key]) => key.toLowerCase() === 'next-action')
            if (match) {
              // @ts-expect-error test-only instrumentation on window
              window.__capturedActions.push({ nextAction: match[1], body: init.body })
            }
          }
        } catch {
          // best-effort instrumentation only
        }
        return originalFetch(...args)
      }
    })

    const decoyName = 'Decoy Applicant'
    const decoyId = await mk(`mgmt-decoy-${Date.now()}@example.test`, 'pending', 'member', decoyName)
    const victimName = 'Victim Applicant'
    const victimId = await mk(`mgmt-victim-${Date.now()}@example.test`, 'pending', 'member', victimName)
    const authorEmail = `mgmt-attacker-${Date.now()}@example.test`
    const authorId = await createPublisher(authorEmail, PASSWORD)
    // Registered for teardown at creation time, not after the assertions.
    // Cleanup placed at the end of the test never runs on a failing run —
    // observed leaving a live approved author account behind during a
    // negative control.
    created.push(authorId)

    // As the real admin, refuse the decoy applicant through the UI — the
    // instrumented fetch() captures the exact Next-Action id this build
    // uses for deleteMember.
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(ADMIN_EMAIL)
    await page.getByLabel('Mot de passe').fill(PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)

    await page.goto('/admin/membres')
    const decoyCard = page.getByRole('article').filter({ hasText: decoyName })
    await decoyCard.getByRole('button', { name: 'Refuser' }).click()
    await decoyCard.getByRole('button', { name: 'Confirmer' }).click()
    await expect(page.getByRole('status').filter({ hasText: /refusée/i })).toBeVisible()

    const captured = await page.evaluate(() => (window as unknown as {
      __capturedActions: { nextAction: string; body: string }[]
    }).__capturedActions)
    const deleteCall = captured.find((c) => c.body === JSON.stringify([decoyId]))
    if (!deleteCall) throw new Error('did not capture the deleteMember Server Action call')
    const nextActionId = deleteCall.nextAction

    // Sanity check: the decoy really is gone, so nextActionId genuinely
    // names deleteMember and not some other function.
    const decoyLookup = await admin.auth.admin.getUserById(decoyId)
    expect(decoyLookup.data?.user ?? null).toBeNull()

    // Sign out the admin, sign in as an author — never granted anything on
    // this screen — then replay that exact call against a different, real
    // pending applicant. A real browser fetch() is used (not an out-of-band
    // HTTP client) so the request carries the same Origin the framework
    // expects from a genuine same-page call; only the identity behind it
    // and the target id are different.
    await Promise.all([
      page.waitForURL((url) => !url.pathname.startsWith('/admin')),
      page.getByRole('button', { name: 'Déconnexion' }).click(),
    ])
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(authorEmail)
    await page.getByLabel('Mot de passe').fill(PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)

    const attack = await page.evaluate(
      async ({ nextActionId, victimId }) => {
        const res = await fetch('/admin/membres', {
          method: 'POST',
          headers: { Accept: 'text/x-component', 'Next-Action': nextActionId },
          body: JSON.stringify([victimId]),
        })
        return { status: res.status, text: await res.text() }
      },
      { nextActionId, victimId },
    )

    // The database's own refusal, not a client-side wall: assert_admin()
    // inside suspend_member (which deleteMember calls first) is what stops
    // this, and its French message is what comes back over the wire.
    //
    // Matched in full, deliberately. A substring like "réservée aux
    // administrateurs" also appears in the page's own forbidden copy
    // ("Cette section est réservée aux administrateurs de la compagnie"),
    // which revalidatePath puts into this same response — so the loose form
    // passed even under a sabotaged build where the victim was genuinely
    // deleted. It proved nothing.
    expect(attack.text).toContain('Action réservée aux administrateurs.')

    // The assertion that matters: the victim's auth user still exists.
    // Asserting only that an error came back would not catch a regression
    // that dropped deleteMember's `guard.error` early return.
    const victimLookup = await admin.auth.admin.getUserById(victimId)
    expect(victimLookup.data?.user).toBeTruthy()
    expect(victimLookup.error).toBeNull()

  })
})

test.describe('as an author who is not an admin', () => {
  let publisherId: string
  const PUBLISHER_EMAIL = `mgmt-author-${Date.now()}@example.test`

  test.beforeAll(async () => {
    publisherId = await createPublisher(PUBLISHER_EMAIL, PASSWORD)
  })

  test.afterAll(async () => {
    await deletePublisher(publisherId)
  })

  test('cannot read the member list', async ({ page }) => {
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(PUBLISHER_EMAIL)
    await page.getByLabel('Mot de passe').fill(PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)

    await page.goto('/admin/membres')

    await expect(page.getByText(/réservée aux administrateurs/i)).toBeVisible()

    // The actual leak this test exists to catch: an author bypassing the
    // column grants and row policies via the service-role client used by
    // listMembers. Asserting only that a refusal message appeared would
    // not have caught the original defect.
    await expect(page.getByText(ADMIN_EMAIL)).toHaveCount(0)
    await expect(page.getByText(PENDING_EMAIL)).toHaveCount(0)

    // Rendered text is not the data barrier: under the sabotaged build this
    // plan's review found, the page LOOKED like "Accès réservé" while the
    // flight payload underneath still carried every member's email — Next
    // renders a page in parallel with its layout, so the layout's early
    // return only hides pixels. Check the response bodies directly, both
    // the normal HTML document and the RSC-only variant (the same payload
    // a client-side navigation would merge in), so a regression that puts
    // the data back on the wire fails here even if nothing visible changes.
    const html = await page.request.get('/admin/membres')
    const htmlBody = await html.text()
    expect(htmlBody).not.toContain(ADMIN_EMAIL)
    expect(htmlBody).not.toContain(PENDING_EMAIL)

    const rsc = await page.request.get('/admin/membres', { headers: { RSC: '1' } })
    const rscBody = await rsc.text()
    expect(rscBody).not.toContain(ADMIN_EMAIL)
    expect(rscBody).not.toContain(PENDING_EMAIL)
  })
})
