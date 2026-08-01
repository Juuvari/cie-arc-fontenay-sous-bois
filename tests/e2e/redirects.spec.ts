import { test, expect } from '@playwright/test'

test('the Wix blog path redirects to /actualites', async ({ page }) => {
  await page.goto('/blog-1')
  await expect(page).toHaveURL(/\/actualites$/)
})

test('the Wix gallery path redirects to /galerie', async ({ page }) => {
  await page.goto('/galerie-photos')
  await expect(page).toHaveURL(/\/galerie$/)
})

test('the Wix competition-calendar path redirects to /pratiquer', async ({ page }) => {
  await page.goto('/tirs-traditionnels')
  await expect(page).toHaveURL(/\/pratiquer$/)
})

test('the sitemap lists the main sections', async ({ request }) => {
  const response = await request.get('/sitemap.xml')
  expect(response.status()).toBe(200)

  const body = await response.text()
  expect(body).toContain('/actualites')
  expect(body).toContain('/galerie')
  expect(body).toContain('/pratiquer')
})

test('robots.txt disallows the admin', async ({ request }) => {
  const response = await request.get('/robots.txt')
  expect(await response.text()).toContain('/admin')
})
