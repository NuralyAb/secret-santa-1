import { expect, test } from './fixtures'

// Specs 009 and 023: the guest landing, language and theme before sign-in.
test('landing: switch language and theme without signing in', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Тайный Санта')

  await page.getByRole('button', { name: 'English' }).first().click()
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Secret Santa')
  await expect(page.getByRole('link', { name: 'Sign in' })).toBeVisible()

  const html = page.locator('html')
  const before = await html.getAttribute('data-theme')
  await page.getByRole('button', { name: /theme/i }).first().click()
  await expect(html).not.toHaveAttribute('data-theme', before ?? '')

  await page.reload() // both choices survive a reload
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Secret Santa')
  await expect(html).not.toHaveAttribute('data-theme', before ?? '')
})

// Spec 009, AC 6: on a wide screen the app scales up 1.25x, with no sideways scroll.
test('desktop: everything 1.25x larger, no horizontal scroll', async ({ page }) => {
  await page.goto('/')
  const signIn = page.getByRole('link', { name: 'Войти' }).first()
  const phone = (await signIn.boundingBox())!.height

  await page.setViewportSize({ width: 1440, height: 900 })
  await expect.poll(async () => (await signIn.boundingBox())!.height / phone).toBeCloseTo(1.25, 1)
  const [scroll, inner] = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  expect(scroll).toBe(inner)
})
