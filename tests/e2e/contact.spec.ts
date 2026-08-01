import { test, expect } from '@playwright/test'

test('the contact form rejects an empty submission', async ({ page }) => {
  await page.goto('/contacts')
  await page.getByRole('button', { name: 'Envoyer' }).click()
  await expect(page.getByLabel('Nom')).toBeFocused()
})

test('a delivery failure tells the sender and offers the club address', async ({ page }) => {
  // RESEND_API_KEY is deliberately unset in CI, so sendContactMessage
  // returns { ok: false } and the fallback path is what runs. This asserts
  // the exact spec §9 requirement: report the failure, surface the address.
  await page.goto('/contacts')

  await page.getByLabel('Nom').fill('Jeanne Test')
  await page.getByLabel('Adresse e-mail').fill('jeanne@example.com')
  await page.getByLabel('Message').fill('Bonjour, comment s\'inscrire ?')
  await page.getByRole('button', { name: 'Envoyer' }).click()

  // Scoped to the form: Next's App Router also mounts a permanent
  // role="alert" live region (in a shadow root under <body>, for announcing
  // client-side navigations to screen readers) that otherwise makes a
  // page-wide getByRole('alert') ambiguous. Our own error alert always
  // renders inside <form>, so scoping there disambiguates without touching
  // what the assertion checks. See tests/e2e/auth.spec.ts for the same fix.
  const alert = page.locator('form').getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert).toContainText(/échoué/i)
  await expect(alert).toContainText('contact@ciedarcfontenaysbois.fr')
})

test('the club postal address is visible without submitting anything', async ({ page }) => {
  await page.goto('/contacts')
  await expect(page.getByText(/fontenay-sous-bois/i).first()).toBeVisible()
})
