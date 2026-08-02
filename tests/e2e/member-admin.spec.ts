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
  })
})
