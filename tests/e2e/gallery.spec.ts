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

async function loginAsPublisher(page: import('@playwright/test').Page) {
  await page.goto('/admin/login')
  await page.getByLabel('Adresse e-mail').fill(EMAIL)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()
  await expect(page).toHaveURL(/\/admin\/articles/)
}

// Creates an album and lands on its edit page (saveAlbum redirects there),
// which is a prerequisite for the MediaUploader to be present at all.
async function createAlbum(page: import('@playwright/test').Page, title: string) {
  await page.goto('/admin/galerie')
  await page.getByRole('link', { name: 'Nouvel album' }).click()
  await page.getByLabel('Titre').fill(title)
  await page.getByLabel('Description').fill('Description de test.')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page).toHaveURL(/\/admin\/galerie\/[0-9a-f-]+/)
}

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
  // The status text only reflects the storage upload finishing —
  // MediaUploader doesn't await addImages, the DB insert that actually
  // attaches the photo to the album. Wait for that request to settle
  // before navigating away, or the next page can render before the photo
  // is in the database.
  await page.waitForLoadState('networkidle')

  await page.goto('/galerie')
  await expect(page.getByRole('heading', { name: 'Bouquet provincial 2026' })).toBeVisible()

  await page.getByRole('link', { name: /bouquet provincial 2026/i }).click()
  await expect(page).toHaveURL(/\/galerie\/bouquet-provincial-2026/)

  await page.getByRole('button', { name: /agrandir/i }).first().click()
  await expect(page.getByRole('dialog')).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

// Regression coverage for a bug where addImages never returned the real
// database ids of freshly uploaded rows: the admin UI stood the photo up
// with a client-invented placeholder id, so a follow-up alt-text edit (or
// delete, in the next test) silently matched no row until the page was
// reloaded and picked up the real id from the server.
test('alt text on a freshly uploaded photo persists after reload', async ({ page }) => {
  await loginAsPublisher(page)
  await createAlbum(page, 'Album texte alternatif 2026')

  await page.getByLabel(/photos de l'album/i).setInputFiles(PHOTO)
  await expect(page.getByRole('status')).toContainText(/1 image envoyée/i, {
    timeout: 30_000,
  })

  await page.getByLabel('Texte alternatif').fill('Tir groupé au bouquet.')
  await page.getByLabel('Texte alternatif').blur()
  // The save fires from onBlur with nothing else on the page changing
  // visibly; wait for that request to finish before reloading, or the
  // reload can race ahead of it and pass for the wrong reason.
  await page.waitForLoadState('networkidle')

  await page.reload()
  await expect(page.getByLabel('Texte alternatif')).toHaveValue('Tir groupé au bouquet.')
})

test('deleting a freshly uploaded photo removes it permanently', async ({ page }) => {
  await loginAsPublisher(page)
  await createAlbum(page, 'Album suppression 2026')

  await page.getByLabel(/photos de l'album/i).setInputFiles(PHOTO)
  await expect(page.getByRole('status')).toContainText(/1 image envoyée/i, {
    timeout: 30_000,
  })

  await page.getByRole('button', { name: 'Supprimer' }).click()
  await page.waitForLoadState('networkidle')

  // Not just gone from the optimistic UI — gone from the database. A
  // reload should not bring it back.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Supprimer' })).toHaveCount(0)
})

// Regression coverage for a bug introduced while making the lightbox's
// background inert: focus restoration was moved into the same synchronous
// click handler as setIndex(null), but the DOM commit that strips `inert`
// from the background (an inert subtree cannot receive focus) hadn't
// happened yet at that point, so .focus() silently did nothing and focus
// dropped to <body>. Uses two photos and asserts on the *second*
// thumbnail specifically — with only one photo on the page, "focus
// returned somewhere" and "focus returned to the thumbnail that opened
// the dialog" are indistinguishable.
test('closing the lightbox returns focus to the thumbnail that opened it', async ({ page }) => {
  await loginAsPublisher(page)
  await createAlbum(page, 'Album focus clavier 2026')

  await page.getByLabel(/photos de l'album/i).setInputFiles([PHOTO, PHOTO])
  await expect(page.getByRole('status')).toContainText(/2 images envoyées/i, {
    timeout: 30_000,
  })
  // The status text above only reflects the storage upload finishing —
  // MediaUploader doesn't await addImages (the DB insert that actually
  // attaches the photos to the album). Wait for that request to settle
  // before a hard navigation, which renders once from whatever is in the
  // database at that instant rather than polling for it to show up.
  await page.waitForLoadState('networkidle')

  await page.goto('/galerie/album-focus-clavier-2026')

  const thumbnails = page.getByRole('button', { name: /agrandir/i })
  await expect(thumbnails).toHaveCount(2)

  // Escape
  await thumbnails.nth(1).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(thumbnails.nth(1)).toBeFocused()

  // Overlay click (away from the image and the close button)
  await thumbnails.nth(1).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('dialog').click({ position: { x: 10, y: 10 } })
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(thumbnails.nth(1)).toBeFocused()

  // Close button
  await thumbnails.nth(1).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.getByRole('button', { name: 'Fermer' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(thumbnails.nth(1)).toBeFocused()
})
