import { test, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublisher, deletePublisher } from './fixtures'

const EMAIL = 'galerie-test@example.com'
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

test('an album created in the admin appears in the public gallery', async ({ page }) => {
  await page.goto('/admin/login')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)

  await page.goto('/admin/galerie')
  await page.getByRole('link', { name: 'Nouvel album' }).click()
  await page.getByLabel('Titre').fill('Bouquet provincial 2026')
  await page.getByLabel('Description').fill('Le défilé et le tir du roi.')
  await page.getByRole('button', { name: 'Enregistrer' }).click()

  await page.getByLabel(/photos de l'album/i).setInputFiles(PHOTO)
  await expect(page.getByRole('status')).toContainText(/1 image envoyée/i, {
    timeout: 30_000,
  })

  await page.goto('/galerie')
  await expect(page.getByRole('heading', { name: 'Bouquet provincial 2026' })).toBeVisible()

  await page.getByRole('link', { name: /bouquet provincial 2026/i }).click()
  await expect(page).toHaveURL(/\/galerie\/bouquet-provincial-2026/)

  await page.getByRole('button', { name: /agrandir/i }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
