import { test, expect } from '@playwright/test'
import { createPublisher, deletePublisher } from './fixtures'

const EMAIL = 'redacteur-test@example.com'
const PASSWORD = 'motdepasse-de-test-42'

let userId: string

test.beforeAll(async () => {
  userId = await createPublisher(EMAIL, PASSWORD)
})

test.afterAll(async () => {
  await deletePublisher(userId)
})

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
})

test('publishing a post makes it visible on the public site', async ({ page }) => {
  await page.getByRole('link', { name: 'Nouvel article' }).click()

  await page.getByLabel('Titre').fill('Concours de printemps')
  await page.getByLabel('Chapô').fill('Une belle journée à Fontenay.')
  await page.getByRole('textbox', { name: 'Contenu' }).fill('Six archers engagés.')
  await page.getByLabel('Publié').check()
  await page.getByRole('button', { name: 'Enregistrer' }).click()

  // Creating a new post redirects to its edit page (mirrors saveAlbum),
  // rather than leaving the publisher on /nouveau where clicking Save
  // again would create a duplicate.
  await expect(page).toHaveURL(/\/admin\/articles\/[0-9a-f-]+/)

  await page.goto('/actualites')
  await expect(page.getByRole('heading', { name: 'Concours de printemps' })).toBeVisible()

  await page.goto('/actualites/concours-de-printemps')
  await expect(page.getByText('Six archers engagés.')).toBeVisible()
})

test('a draft is not reachable by an anonymous visitor', async ({ page, context }) => {
  await page.getByRole('link', { name: 'Nouvel article' }).click()
  await page.getByLabel('Titre').fill('Brouillon secret')
  await page.getByLabel('Chapô').fill('Pas encore prêt.')
  await page.getByRole('textbox', { name: 'Contenu' }).fill('Texte en cours.')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page).toHaveURL(/\/admin\/articles\/[0-9a-f-]+/)

  await context.clearCookies()

  await page.goto('/actualites')
  await expect(page.getByRole('heading', { name: 'Brouillon secret' })).toHaveCount(0)

  const response = await page.goto('/actualites/brouillon-secret')
  expect(response?.status()).toBe(404)
  await expect(page.getByRole('heading', { name: /n'existe pas/i })).toBeVisible()
})
