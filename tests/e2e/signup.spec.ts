import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const EMAIL = `inscription-${Date.now()}@example.test`
const PASSWORD = 'motdepasse-de-test-42'

// A second, independent account for the "cannot be skipped" test. Playwright
// gives every test() a fresh, cookie-less browser context by default (no
// storageState is configured in playwright.config.ts), so test 1's session
// is not actually available here — this account exists so the test does not
// depend on that fact holding. It signs up and deliberately stops before
// the complement step, so its profile never gets a display_name/
// signup_message beyond handle_new_user()'s default. If the redirect this
// test checks for were ever removed, this account would land on
// /compte/en-attente instead, for real — not vacuously.
const SKIP_EMAIL = `inscription-skip-${Date.now()}@example.test`

async function deleteTestUser(email: string) {
  const { data } = await admin.auth.admin.listUsers()
  const user = data.users.find((u) => u.email === email)
  if (user) await admin.auth.admin.deleteUser(user.id)
}

test.afterAll(async () => {
  await deleteTestUser(EMAIL)
  await deleteTestUser(SKIP_EMAIL)
})

test('signing up leads to the complement step, then the waiting page', async ({ page }) => {
  await page.goto('/inscription')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: "Demander un accès" }).click()

  await expect(page).toHaveURL(/\/inscription\/complement/)

  await page.getByLabel('Nom complet').fill('Jeanne Testeuse')
  await page.getByLabel(/présentez-vous/i).fill('Licence 123456, je tire le mardi soir.')
  await page.getByRole('button', { name: 'Envoyer ma demande' }).click()

  await expect(page).toHaveURL(/\/compte\/en-attente/)
  await expect(page.getByRole('heading', { name: /en attente/i })).toBeVisible()
})

test('the complement step cannot be skipped', async ({ page }) => {
  await page.goto('/inscription')
  await page.getByLabel('Adresse e-mail').fill(SKIP_EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: "Demander un accès" }).click()
  await expect(page).toHaveURL(/\/inscription\/complement/)

  // Stop here — no name, no message — then try to jump straight to the
  // waiting page.
  await page.goto('/compte/en-attente')
  await expect(page).toHaveURL(/\/inscription\/complement/)
})

test('a pending member cannot reach the admin', async ({ page }) => {
  await page.goto('/admin/articles')
  await expect(page).not.toHaveURL(/\/admin\/articles/)
})

// The test above runs logged out (a fresh Playwright context has no
// cookies), so it really only proves the same thing as auth.spec.ts's
// "unreachable when logged out" test — it never signs in, so it cannot
// distinguish "no session" from "pending session". The gate that actually
// matters for this task is app/admin/layout.tsx's is_publisher() check,
// which runs regardless of URL and does not redirect a signed-in,
// non-publisher visitor away — it renders "Accès réservé" at the same
// /admin/articles URL (see the identical pattern already established in
// tests/e2e/auth.spec.ts's "a suspended author cannot reach the admin").
// This test signs in as test 1's now-pending, profile-completed account and
// checks that gate directly.
test('a signed-in pending member is denied by the admin gate', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()

  await expect(page).toHaveURL(/\/admin\/articles/)
  await expect(page.getByRole('heading', { name: 'Accès réservé' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Articles' })).not.toBeVisible()
})

test('the OAuth callback fails gracefully without a valid code', async ({ page }) => {
  await page.goto('/auth/callback?error=access_denied')
  await expect(page).toHaveURL(/\/connexion/)
  // Scoped to <main> — Next's route announcer also carries role="alert"
  // (id="__next-route-announcer__"), a collision already hit twice in this
  // project (see the password-reset plan's getByRole('status') note).
  await expect(page.locator('main').getByRole('alert')).toContainText(/connexion/i)
})

test('the OAuth callback rejects a bogus code', async ({ page }) => {
  await page.goto('/auth/callback?code=not-a-real-code')
  await expect(page).toHaveURL(/\/connexion/)
})
