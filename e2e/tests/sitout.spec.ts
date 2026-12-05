import { expect, test } from '@playwright/test'
import { createGroup, draw, join, pageAs, recipientOf, signUp } from './helpers'

// Spec 030 (N16): join but skip this year, come back, skip again, stay out of the draw.
test('sit out a year: join, return, skip, stay out of the draw', async ({ browser }) => {
  const org = await signUp('Организатор')
  const players = await Promise.all(['Асель', 'Ерлан', 'Жанар'].map((n) => signUp(n)))
  const sitter = await signUp('Тимур')
  const g = await createGroup(org)
  for (const p of players) await join(p, g)

  const page = await pageAs(browser, sitter)
  await page.goto(`/join/${g.code}`)
  await page.getByRole('button', { name: 'Вступить, но пропустить этот год' }).click()
  await expect(page.getByRole('heading', { name: 'Вы пропускаете этот год' })).toBeVisible()

  await page.getByRole('button', { name: 'Вернуться в игру' }).click()
  await expect(page.getByRole('button', { name: 'В этом году пропускаю' })).toBeVisible()
  await page.getByRole('button', { name: 'В этом году пропускаю' }).click()
  await expect(page.getByRole('heading', { name: 'Вы пропускаете этот год' })).toBeVisible()

  const orgPage = await pageAs(browser, org)
  await orgPage.goto(`/g/${g.id}`)
  await expect(orgPage.getByText('Пропускают этот год: 1')).toBeVisible()

  await draw(org, g)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Вы пропускаете этот год' })).toBeVisible()
  const tabs = page.getByRole('navigation', { name: 'Разделы группы' })
  await expect(tabs.getByRole('link', { name: 'Группа' })).toBeVisible()
  await expect(tabs.getByRole('link', { name: 'Подопечный' })).toHaveCount(0)

  for (const u of [org, ...players]) {
    expect((await recipientOf(u, g)).user_id).not.toBe(sitter.id)
  }
})
