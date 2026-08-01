import { test, expect } from '@playwright/test'

test('the homepage carries the required sections', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Nous rejoindre' }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Actualités' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Nos disciplines' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Informations pratiques' })).toBeVisible()
})

test('the footer shows the federation affiliation numbers', async ({ page }) => {
  await page.goto('/')

  await expect(page.getByText('08 94 260')).toBeVisible()
  await expect(page.getByText('09404ET0097')).toBeVisible()
})

test('the homepage links to the five disciplines', async ({ page }) => {
  await page.goto('/')

  for (const discipline of ['FITA', 'Salle', 'Beursault', 'Fédéral', 'Loisir']) {
    await expect(page.getByRole('heading', { name: discipline })).toBeVisible()
  }
})
