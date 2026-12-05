import { expect, test } from '@playwright/test'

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
