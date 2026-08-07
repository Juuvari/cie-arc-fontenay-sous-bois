import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'
import { createPublisher, deletePublisher } from './fixtures'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

const MAILPIT_URL = 'http://127.0.0.1:54324'

const KNOWN = `reset-known-${Date.now()}@example.test`
let knownId: string

test.beforeAll(async () => {
  const { data, error } = await admin.auth.admin.createUser({
    email: KNOWN, password: 'motdepasse-de-test-42', email_confirm: true,
  })
  if (error) throw error
  knownId = data.user.id
})

test.afterAll(async () => {
  if (knownId) await admin.auth.admin.deleteUser(knownId)
})

// Mailpit lists newest-first, so the first message addressed to `email` is
// always the one just requested — even when earlier tests in this file left
// prior messages for the same address sitting in the inbox.
async function readResetLink(email: string): Promise<string> {
  const listResponse = await fetch(`${MAILPIT_URL}/api/v1/messages`)
  const list = await listResponse.json()
  const message = (list.messages as Array<{ ID: string; To: Array<{ Address: string }> }>).find(
    (candidate) => candidate.To?.some((to) => to.Address === email),
  )
  if (!message) throw new Error(`No Mailpit message found for ${email}`)

  const detailResponse = await fetch(`${MAILPIT_URL}/api/v1/message/${message.ID}`)
  const detail = await detailResponse.json()
  const linkMatch = (detail.Text as string).match(/Reset password \(\s*(\S+)\s*\)/)
  if (!linkMatch) throw new Error(`No reset link found in message body: ${detail.Text}`)
  return linkMatch[1]
}

async function submit(page: import('@playwright/test').Page, email: string) {
  await page.goto('/mot-de-passe/reinitialisation')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByRole('button', { name: 'Envoyer le lien' }).click()
  return page.locator('form').getByRole('status').textContent()
}

test('a known and an unknown address produce identical responses', async ({ page }) => {
  const known = await submit(page, KNOWN)
  const unknown = await submit(page, `reset-unknown-${Date.now()}@example.test`)

  expect(known?.trim()).toBeTruthy()
  expect(known?.trim()).toBe(unknown?.trim())
})

test('the confirmation does not state whether an account exists', async ({ page }) => {
  const message = await submit(page, KNOWN)
  expect(message).toMatch(/si un compte existe/i)
})

test('a member can complete a reset and sign in with the new password', async ({ page }) => {
  const NEW_PASSWORD = 'nouveau-mot-de-passe-73'

  // Its own address, requested exactly once, rather than the shared KNOWN
  // that the two tests above have already fired resets at — the same shape
  // the two tests below use, and the one that has never been flaky.
  //
  // Every reset request rotates the recovery token server-side while GoTrue
  // throttles how many mails actually leave, so reusing one address across
  // several requests means the newest *delivered* mail can carry a token a
  // later request already superseded. That is a real hazard and this avoids
  // it — but it was NOT the cause of this test's intermittent
  // otp_expired failure: the failure survived this change. See the note in
  // playwright.config.ts on why the suite runs at one worker.
  const RESET_EMAIL = `reset-complete-${Date.now()}@example.test`
  const { data: subject, error: subjectError } = await admin.auth.admin.createUser({
    email: RESET_EMAIL,
    password: 'mot-de-passe-original-11',
    email_confirm: true,
  })
  if (subjectError) throw subjectError

  try {
    await submit(page, RESET_EMAIL)
    const link = await readResetLink(RESET_EMAIL)

    // Follow the link Mailpit actually delivered — not a URL we construct
    // ourselves — so this test exercises the real GoTrue redirect chain
    // (verify -> /auth/callback -> /mot-de-passe/nouveau) end to end.
    await page.goto(link)
    await expect(page).toHaveURL(/\/mot-de-passe\/nouveau/)

    await page.getByLabel('Nouveau mot de passe').fill(NEW_PASSWORD)
    await page.getByLabel('Confirmer le mot de passe').fill(NEW_PASSWORD)
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page).toHaveURL(/\/connexion\?reinitialise=1/)

    await page.getByLabel('Adresse e-mail').fill(RESET_EMAIL)
    await page.getByLabel('Mot de passe').fill(NEW_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()

    // signIn() redirects to /admin/articles on any successful password
    // authentication regardless of publisher status (see auth.spec.ts) —
    // staying on /connexion means the password was rejected.
    await expect(page).toHaveURL(/\/admin\/articles/)
  } finally {
    await admin.auth.admin.deleteUser(subject.user.id)
  }
})

test('a normally signed-in member cannot change their password without a reset link', async ({
  page,
}) => {
  const GATE_EMAIL = `reset-gate-${Date.now()}@example.test`
  const GATE_PASSWORD = 'motdepasse-de-test-42'
  const ATTEMPTED_PASSWORD = 'mot-de-passe-vole-99'
  const gateId = await createPublisher(GATE_EMAIL, GATE_PASSWORD)

  try {
    await page.goto('/connexion')
    await page.getByLabel('Adresse e-mail').fill(GATE_EMAIL)
    await page.getByLabel('Mot de passe').fill(GATE_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)

    // No recovery link was followed — no recovery cookie exists — yet this
    // is a normal, ordinary signed-in session.
    await page.goto('/mot-de-passe/nouveau')
    await page.getByLabel('Nouveau mot de passe').fill(ATTEMPTED_PASSWORD)
    await page.getByLabel('Confirmer le mot de passe').fill(ATTEMPTED_PASSWORD)
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page.locator('form').getByRole('alert')).toContainText(/plus valide/i)

    // The point of the test: prove the password was NOT changed, not merely
    // that an error was shown (an error would also appear on a genuinely
    // expired link, after the password had already been swapped). The gate
    // rejected the attempt without signing the member out, so a fresh
    // /connexion visit would just bounce back to "/" (middleware redirects
    // a signed-in visitor away from /connexion) — sign out explicitly first.
    await page.goto('/admin/articles')
    await page.getByRole('button', { name: 'Déconnexion' }).click()
    await expect(page).toHaveURL(/\/connexion/)

    await page.getByLabel('Adresse e-mail').fill(GATE_EMAIL)
    await page.getByLabel('Mot de passe').fill(GATE_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)
    await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible()
  } finally {
    await deletePublisher(gateId)
  }
})

test('an abandoned reset does not authorise a later ordinary session', async ({ page }) => {
  const VICTIM_EMAIL = `reset-victim-${Date.now()}@example.test`
  const BYSTANDER_EMAIL = `reset-bystander-${Date.now()}@example.test`
  const BYSTANDER_PASSWORD = 'motdepasse-de-test-42'
  const ATTEMPTED_PASSWORD = 'mot-de-passe-vole-99'

  const { data: victim, error: victimError } = await admin.auth.admin.createUser({
    email: VICTIM_EMAIL,
    password: 'mot-de-passe-original-11',
    email_confirm: true,
  })
  if (victimError) throw victimError
  const bystanderId = await createPublisher(BYSTANDER_EMAIL, BYSTANDER_PASSWORD)

  try {
    // 1. Victim V requests a reset and opens the link — establishing the
    // recovery session in this browser context — but abandons it without
    // ever submitting the set-password form.
    await submit(page, VICTIM_EMAIL)
    const link = await readResetLink(VICTIM_EMAIL)
    await page.goto(link)
    await expect(page).toHaveURL(/\/mot-de-passe\/nouveau/)

    // 2. Sign out of the recovery session without using it.
    await page.goto('/admin/articles')
    await page.getByRole('button', { name: 'Déconnexion' }).click()
    await expect(page).toHaveURL(/\/connexion/)

    // 3. Bystander B signs in normally, in the SAME browser context.
    await page.getByLabel('Adresse e-mail').fill(BYSTANDER_EMAIL)
    await page.getByLabel('Mot de passe').fill(BYSTANDER_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)

    // 4. Go straight to the set-password form and try to change B's password.
    // No recovery link was ever followed for B — this session's own amr
    // claim must say 'password', not 'recovery', regardless of anything V
    // left behind.
    await page.goto('/mot-de-passe/nouveau')
    await page.getByLabel('Nouveau mot de passe').fill(ATTEMPTED_PASSWORD)
    await page.getByLabel('Confirmer le mot de passe').fill(ATTEMPTED_PASSWORD)
    await page.getByRole('button', { name: 'Enregistrer' }).click()

    await expect(page.locator('form').getByRole('alert')).toContainText(/plus valide/i)

    // 5. The assertion that matters: B's ORIGINAL password still signs in.
    // Checking only for the error message would pass even if the password
    // had actually been changed by V's leftover authorisation.
    await page.goto('/admin/articles')
    await page.getByRole('button', { name: 'Déconnexion' }).click()
    await expect(page).toHaveURL(/\/connexion/)

    await page.getByLabel('Adresse e-mail').fill(BYSTANDER_EMAIL)
    await page.getByLabel('Mot de passe').fill(BYSTANDER_PASSWORD)
    await page.getByRole('button', { name: 'Se connecter' }).click()
    await expect(page).toHaveURL(/\/admin\/articles/)
    await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible()
  } finally {
    await deletePublisher(bystanderId)
    if (victim?.user) await admin.auth.admin.deleteUser(victim.user.id)
  }
})
