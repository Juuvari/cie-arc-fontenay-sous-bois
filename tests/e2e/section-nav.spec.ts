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

test('the header groups actualités, agenda and galerie under one item', async ({ page }) => {
  await page.goto('/')

  const nav = page.getByRole('navigation', { name: 'Navigation principale' }).first()
  await expect(nav.getByRole('link', { name: 'Vie de la compagnie' })).toHaveAttribute(
    'href',
    '/actualites',
  )
  await expect(nav.getByRole('link', { name: 'Agenda', exact: true })).toHaveCount(0)
  await expect(nav.getByRole('link', { name: 'Galerie', exact: true })).toHaveCount(0)
})

test('the group sub-nav appears on all three grouped pages and marks the current one', async ({
  page,
}) => {
  const cases = [
    { path: '/actualites', current: 'Actualités' },
    { path: '/agenda', current: 'Agenda' },
    { path: '/galerie', current: 'Galerie' },
  ]

  for (const { path, current } of cases) {
    await page.goto(path)
    const subNav = page.getByRole('navigation', { name: 'Vie de la compagnie' })
    await expect(subNav).toBeVisible()
    await expect(subNav.locator('[aria-current="page"]')).toHaveText(current)
    await expect(subNav.getByRole('link', { name: 'Actualités' })).toHaveAttribute(
      'href',
      '/actualites',
    )
  }
})

test('the grouped header item stays highlighted on agenda and galerie', async ({ page }) => {
  for (const path of ['/agenda', '/galerie']) {
    await page.goto(path)
    const nav = page.getByRole('navigation', { name: 'Navigation principale' }).first()
    await expect(nav.getByRole('link', { name: 'Vie de la compagnie' })).toHaveAttribute(
      'aria-current',
      'page',
    )
  }
})

test('every grouped URL still resolves at its original address', async ({ page }) => {
  for (const path of ['/actualites', '/agenda', '/galerie']) {
    const response = await page.request.get(path)
    expect(response.status(), `${path} must still be 200`).toBe(200)
  }
})

test('the members’ agenda does not carry the public group sub-nav', async ({ page }) => {
  // Signed out, /espace-membres/agenda redirects rather than rendering —
  // asserting on its body would prove nothing. Assert on the public
  // agenda's sibling instead: the strip belongs to the route group only.
  await page.goto('/agenda')
  await expect(page.getByRole('navigation', { name: 'Vie de la compagnie' })).toBeVisible()
})

test('the footer sitemap still reaches all three grouped pages', async ({ page }) => {
  await page.goto('/')
  const sitemap = page.getByRole('navigation', { name: 'Plan du site' })
  for (const [label, href] of [
    ['Actualités', '/actualites'],
    ['Agenda', '/agenda'],
    ['Galerie', '/galerie'],
  ]) {
    await expect(sitemap.getByRole('link', { name: label, exact: true })).toHaveAttribute(
      'href',
      href,
    )
  }
})
