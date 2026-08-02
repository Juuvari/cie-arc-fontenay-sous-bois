import { test, expect } from '@playwright/test'
import { createPublisher, createSuspendedAuthor, deletePublisher } from './fixtures'

const EMAIL = 'archer-test@example.com'
const PASSWORD = 'motdepasse-de-test-42'

const SUSPENDED_EMAIL = 'archer-suspendu@example.com'
const SUSPENDED_PASSWORD = 'motdepasse-de-test-42'

let userId: string
let suspendedUserId: string

test.beforeAll(async () => {
  userId = await createPublisher(EMAIL, PASSWORD)
  suspendedUserId = await createSuspendedAuthor(SUSPENDED_EMAIL, SUSPENDED_PASSWORD)
})

test.afterAll(async () => {
  await deletePublisher(userId)
  await deletePublisher(suspendedUserId)
})

test('the admin is unreachable when logged out', async ({ page }) => {
  await page.goto('/admin')
  await expect(page).toHaveURL(/\/connexion/)
  await expect(page.getByRole('heading', { name: /connexion/i })).toBeVisible()
})

test('the admin article list is unreachable when logged out', async ({ page }) => {
  await page.goto('/admin/articles')
  await expect(page).toHaveURL(/\/connexion/)
})

test('the old admin login path redirects to the shared login', async ({ page }) => {
  await page.goto('/admin/login')
  await expect(page).toHaveURL(/\/connexion$/)
})

test('a signed-out visitor reaches /connexion and sees the form', async ({ page }) => {
  await page.goto('/connexion')
  await expect(page).toHaveURL(/\/connexion$/)
  await expect(page.getByRole('heading', { name: /connexion/i })).toBeVisible()
  await expect(page.getByLabel('Adresse e-mail')).toBeVisible()
})

test('a signed-in user visiting /connexion is sent home', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)

  await page.goto('/connexion')
  await expect(page).toHaveURL(/^[^?]*\/$/)
})

test('a publisher can sign in and reach the admin', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()

  await expect(page).toHaveURL(/\/admin\/articles/)
  await expect(page.getByRole('heading', { name: 'Articles' })).toBeVisible()
})

test('a suspended author cannot reach the admin', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(SUSPENDED_EMAIL)
  await page.getByLabel('Mot de passe').fill(SUSPENDED_PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()

  await expect(page).toHaveURL(/\/admin\/articles/)
  await expect(page.getByRole('heading', { name: 'Accès réservé' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Articles' })).not.toBeVisible()

  // Direct navigation must also be gated, not just the post-login redirect.
  await page.goto('/admin')
  await expect(page.getByRole('heading', { name: 'Accès réservé' })).toBeVisible()
})

test('wrong credentials show an error and do not sign in', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill('mauvais-mot-de-passe')
  await page.getByRole('button', { name: 'Se connecter' }).click()

  // Scoped to the form: Next's App Router also mounts a permanent
  // role="alert" live region (in a shadow root under <body>, for announcing
  // client-side navigations to screen readers) that otherwise makes a
  // page-wide getByRole('alert') ambiguous. Our own error alert always
  // renders inside <form>, so scoping there disambiguates without touching
  // what the assertion checks.
  await expect(page.locator('form').getByRole('alert')).toContainText(/identifiants/i)
  await expect(page).toHaveURL(/\/connexion/)
})

test('a signed-in publisher can sign out', async ({ page }) => {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)

  await page.getByRole('button', { name: 'Déconnexion' }).click()
  await expect(page).toHaveURL(/\/connexion/)

  await page.goto('/admin/articles')
  await expect(page).toHaveURL(/\/connexion/)
})
