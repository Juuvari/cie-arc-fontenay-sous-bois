import { test, expect } from '@playwright/test'

test('the section sub-nav on a child page links to its siblings', async ({ page }) => {
  await page.goto('/la-compagnie/histoire')

  const subNav = page.getByRole('navigation', { name: 'Pages de la section' })
  await expect(subNav).toBeVisible()
  await expect(subNav.getByRole('link', { name: 'Direction et membres' })).toHaveAttribute(
    'href',
    '/la-compagnie/direction',
  )
})

test('the section sub-nav is not nested inside the article (no prose bullet styling)', async ({
  page,
}) => {
  await page.goto('/la-compagnie/histoire')

  const subNav = page.getByRole('navigation', { name: 'Pages de la section' })
  const nestedInArticle = page.locator('article.prose-club nav[aria-label="Pages de la section"]')
  await expect(nestedInArticle).toHaveCount(0)

  const firstItemMarker = await subNav
    .getByRole('link', { name: 'Présentation' })
    .locator('..')
    .evaluate((li) => getComputedStyle(li).listStyleType)
  expect(firstItemMarker).toBe('none')
})

test('the current page in the section sub-nav carries aria-current="page"', async ({ page }) => {
  await page.goto('/la-compagnie/histoire')

  const subNav = page.getByRole('navigation', { name: 'Pages de la section' })
  const currentLink = subNav.locator('[aria-current="page"]')
  await expect(currentLink).toHaveText('Histoire de la Compagnie')
})

test('the section sub-nav is not shown on a page whose section has just one page', async ({
  page,
}) => {
  await page.goto('/actualites')
  await expect(page.getByRole('navigation', { name: 'Pages de la section' })).toHaveCount(0)
})

test('the footer sitemap lists a section\'s child pages', async ({ page }) => {
  await page.goto('/')

  const footerNav = page.getByRole('navigation', { name: 'Plan du site' })
  await expect(footerNav.getByRole('link', { name: 'Histoire de la Compagnie' })).toHaveAttribute(
    'href',
    '/la-compagnie/histoire',
  )
  await expect(footerNav.getByRole('link', { name: 'Direction et membres' })).toHaveAttribute(
    'href',
    '/la-compagnie/direction',
  )
  await expect(
    footerNav.getByRole('link', { name: 'École de Tir Jeunes/Adultes' }),
  ).toHaveAttribute('href', '/pratiquer/ecole-de-tir')
})

test('the mobile menu returns focus to the toggle button after closing', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')

  const toggle = page.getByRole('button', { name: 'Menu' })
  await toggle.click()

  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  await expect(nav).toBeVisible()

  // Confirm focus actually left the toggle button and moved into the
  // menu, so closing it has to actively restore focus rather than
  // trivially leaving it where it already was.
  await expect(nav.getByRole('link').first()).toBeFocused()

  await page.keyboard.press('Escape')

  await expect(toggle).toBeFocused()
})

test('the mobile menu closes on click outside', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await page.goto('/')

  const toggle = page.getByRole('button', { name: 'Menu' })
  await toggle.click()

  const nav = page.getByRole('navigation', { name: 'Navigation principale' })
  await expect(nav).toBeVisible()

  await page.mouse.click(200, 700)

  await expect(nav).toBeHidden()
})
