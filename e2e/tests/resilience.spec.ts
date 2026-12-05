import { expect, flushCoverage, test } from './fixtures'

// After a deploy the old screen chunks are gone: reload once, then a clear page with "Обновить", never a blank screen.
test('a missing screen chunk shows a reload page instead of a blank screen', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Тайный Санта')

  const chunk = '**/src/pages/Login.tsx*'
  await page.route(chunk, (r) => r.abort())
  await page.getByRole('link', { name: 'Войти' }).first().click()

  // one automatic reload into the "new version", which still lacks the chunk, then the fallback page
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить страницу' })).toBeVisible()
  // the fallback can flash before the automatic reload: poll, since a reload mid-read throws
  await expect
    .poll(() => page.evaluate(() => sessionStorage.getItem('sm_chunk_reload_at')).catch(() => null))
    .not.toBeNull()
  await expect(page.getByRole('heading', { name: 'Не удалось загрузить страницу' })).toBeVisible()

  await flushCoverage(page) // the reload below would drop the fallback page's coverage
  await page.unroute(chunk)
  await page.getByRole('button', { name: 'Обновить' }).click()
  await expect(page.getByRole('button', { name: 'Получить код' }).or(page.getByRole('button', { name: 'Войти' })).first()).toBeVisible()
})

// A language whose dictionary cannot load: say so, keep the current language, do not remember the failed choice.
test('a failed language load keeps the current language and tells the user', async ({ page }) => {
  await page.route('**/src/lib/i18n/kk.ts*', (r) => r.abort())
  await page.goto('/')
  await expect(page.getByRole('heading', { level: 2 })).toContainText('Тайный Санта')

  const alerts: string[] = []
  page.on('dialog', (d) => {
    alerts.push(d.message())
    void d.accept() // an open alert would block the page, coverage collection included
  })
  await page.getByRole('button', { name: 'Қазақша' }).first().click()
  await expect.poll(() => alerts).toEqual([expect.stringContaining('Не удалось загрузить язык')])

  await expect(page.getByRole('heading', { level: 2 })).toContainText('Тайный Санта')
  expect(await page.evaluate(() => localStorage.getItem('sm_lang'))).not.toBe('kk')
  await expect(page.getByRole('button', { name: 'Русский' }).first()).toHaveAttribute('aria-pressed', 'true')
})
