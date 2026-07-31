import { test, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublisher, deletePublisher } from './fixtures'

const EMAIL = 'photographe-test@example.com'
const PASSWORD = 'motdepasse-de-test-42'
const dirname = path.dirname(fileURLToPath(import.meta.url))
const PHOTO = path.join(dirname, 'fixtures', 'photo-test.jpg')

let userId: string

test.beforeAll(async () => {
  userId = await createPublisher(EMAIL, PASSWORD)
})

test.afterAll(async () => {
  await deletePublisher(userId)
})

test('an uploaded cover image appears on the public post', async ({ page }) => {
  await page.goto('/admin/login')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)

  await page.goto('/admin/articles/nouveau')
  await page.getByLabel('Titre').fill('Sortie au bouquet')
  await page.getByLabel('Chapô').fill('Photos de la journée.')
  await page.getByRole('textbox', { name: 'Contenu' }).fill('Compte rendu.')

  await page.getByLabel(/image de couverture/i).setInputFiles(PHOTO)
  await expect(page.getByRole('status')).toContainText(/1 image envoyée/i, {
    timeout: 30_000,
  })

  await page.getByLabel('Publié').check()
  await page.getByRole('button', { name: 'Enregistrer' }).click()

  // Scoped to the last status region: the uploader's own "N images
  // envoyées" status paragraph stays mounted after a successful upload, so
  // a bare getByRole('status') is ambiguous once the save confirmation
  // (a second role="status" paragraph, rendered after it) also appears.
  await expect(page.getByRole('status').last()).toContainText(/enregistré/i)

  await page.goto('/actualites/sortie-au-bouquet')
  const image = page.locator('article img').first()
  await expect(image).toBeVisible()

  // naturalWidth > 0 proves the browser actually decoded the file. A broken
  // src still yields a visible <img> element with naturalWidth === 0.
  const naturalWidth = await image.evaluate(
    (node) => (node as HTMLImageElement).naturalWidth,
  )
  expect(naturalWidth).toBeGreaterThan(0)
})
