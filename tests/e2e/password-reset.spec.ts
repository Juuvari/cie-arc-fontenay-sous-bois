import { test, expect } from '@playwright/test'
import { createClient } from '@supabase/supabase-js'

const admin = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!,
  { auth: { persistSession: false, autoRefreshToken: false } },
)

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
