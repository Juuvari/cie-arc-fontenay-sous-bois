import { test, expect } from '@playwright/test'
import { createApprovedMember, deletePublisher } from './fixtures'

const PASSWORD = 'motdepasse-de-test-42'
const READER_EMAIL = `annuaire-lecteur-${Date.now()}@example.test`
const SUBJECT_EMAIL = `annuaire-sujet-${Date.now()}@example.test`

let readerId: string
let subjectId: string

test.beforeAll(async () => {
  readerId = await createApprovedMember(READER_EMAIL, PASSWORD, 'Lecteur Annuaire')
  subjectId = await createApprovedMember(SUBJECT_EMAIL, PASSWORD, 'Sujet Annuaire')
})

test.afterAll(async () => {
  await deletePublisher(readerId)
  await deletePublisher(subjectId)
})

async function signIn(page: import('@playwright/test').Page, email: string) {
  await page.goto('/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe').fill(PASSWORD)
  await page.getByRole('button', { name: 'Se connecter' }).click()

  // signIn() (app/(public)/connexion/actions.ts) always redirects to
  // /admin/articles regardless of role — a plain member isn't a publisher,
  // so this lands on the admin gate's "Accès réservé" screen rather than
  // /admin/articles' content, but the URL itself is the signal that the
  // server action's redirect (and its Set-Cookie) has actually completed.
  // Without waiting for it, the very next navigation can race the cookie
  // write and reach /espace-membres/annuaire while still signed out.
  await expect(page).toHaveURL(/\/admin\/articles/)
}

test('an approved member reaches the directory and sees another member', async ({ page }) => {
  await signIn(page, READER_EMAIL)

  await page.goto('/espace-membres/annuaire')
  await expect(page.getByRole('link', { name: /Sujet Annuaire/ })).toBeVisible()

  await page.getByRole('link', { name: /Sujet Annuaire/ }).click()
  await expect(page.getByRole('heading', { name: 'Sujet Annuaire' })).toBeVisible()
  await expect(page.getByText(SUBJECT_EMAIL)).toBeVisible()
})

test('a signed-out visitor cannot reach the members area', async ({ page }) => {
  await page.goto('/espace-membres/annuaire')
  await expect(page).toHaveURL(/\/connexion/)
})

test('a member can share a phone number and another member then sees it', async ({ page }) => {
  await signIn(page, SUBJECT_EMAIL)

  await page.goto('/espace-membres/profil')
  await page.getByLabel('Téléphone', { exact: true }).fill('0102030405')
  await page.getByLabel(/Afficher mon téléphone/).check()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status')).toContainText(/enregistr/i)

  // The point of the test: visible to *another* member, from the database,
  // not merely echoed back on the form that set it.
  await page.context().clearCookies()
  await signIn(page, READER_EMAIL)
  await page.goto(`/espace-membres/annuaire/${subjectId}`)
  await expect(page.getByText('0102030405')).toBeVisible()
})

test('a hidden phone number is absent from the response body, not just the page', async ({
  page,
}) => {
  await signIn(page, SUBJECT_EMAIL)
  await page.goto('/espace-membres/profil')
  await page.getByLabel('Téléphone', { exact: true }).fill('0605040302')
  await page.getByLabel(/Afficher mon téléphone/).uncheck()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('status')).toContainText(/enregistr/i)

  await page.context().clearCookies()
  await signIn(page, READER_EMAIL)

  // Asserted against the raw body, not the DOM. Cycle 1 proved data can
  // sit in the flight payload while the screen shows nothing, so a
  // getByText assertion cannot see this class of leak.
  const response = await page.request.get(`/espace-membres/annuaire/${subjectId}`)
  expect(await response.text()).not.toContain('0605040302')
})
