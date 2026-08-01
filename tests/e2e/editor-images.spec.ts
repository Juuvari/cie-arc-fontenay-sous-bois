import { test, expect } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createPublisher, deletePublisher } from './fixtures'

const EMAIL = 'illustrateur-test@example.com'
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

test.beforeEach(async ({ page }) => {
  await page.goto('/admin/login')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
})

async function insertImage(page: import('@playwright/test').Page, alt: string) {
  await page.getByRole('button', { name: 'Image', exact: true }).click()
  await page.getByLabel('Photo à insérer').setInputFiles(PHOTO)
  await expect(page.getByRole('status')).toContainText(/1 image envoyée/i, {
    timeout: 30_000,
  })
  await page.getByRole('textbox', { name: 'Texte alternatif', exact: true }).fill(alt)
  await page.getByRole('button', { name: 'Insérer', exact: true }).click()
}

test('a publisher inserts an image into an article and it appears, decoded, on the published page', async ({
  page,
}) => {
  await page.getByRole('link', { name: 'Nouvel article' }).click()

  await page.getByLabel('Titre').fill('Reportage photo du concours')
  await page.getByLabel('Chapô').fill('Retour en images sur la journée.')
  await page.getByRole('textbox', { name: 'Contenu' }).click()
  await page.keyboard.type('Une belle journée de tir. ')

  await insertImage(page, 'Archers alignés au pas de tir.')

  await page.getByLabel('Publié').check()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page).toHaveURL(/\/admin\/articles\/[0-9a-f-]+/)

  await page.goto('/actualites/reportage-photo-du-concours')

  const image = page.locator('article img[alt="Archers alignés au pas de tir."]')
  await expect(image).toBeVisible()

  // naturalWidth > 0 proves the browser actually decoded the file. A broken
  // src still yields a visible <img> element with naturalWidth === 0. next/image
  // lazy-loads by default, so poll rather than reading naturalWidth the
  // instant the element becomes visible.
  await expect
    .poll(() => image.evaluate((node) => (node as HTMLImageElement).naturalWidth), {
      timeout: 10_000,
    })
    .toBeGreaterThan(0)
})

test('alt text entered at insert survives a reload', async ({ page }) => {
  await page.getByRole('link', { name: 'Nouvel article' }).click()

  await page.getByLabel('Titre').fill('Article avec photo relue')
  await page.getByLabel('Chapô').fill('Vérification du texte alternatif.')
  await page.getByRole('textbox', { name: 'Contenu' }).click()
  await page.keyboard.type('Texte de contexte. ')

  await insertImage(page, 'Cible touchée en plein centre.')

  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page).toHaveURL(/\/admin\/articles\/[0-9a-f-]+/)

  await page.reload()

  const editorImage = page.locator(
    '[role="textbox"][aria-label="Contenu"] img[alt="Cible touchée en plein centre."]',
  )
  await expect(editorImage).toBeVisible()
})
