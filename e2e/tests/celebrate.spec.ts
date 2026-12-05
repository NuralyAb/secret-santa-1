import { expect, test } from './fixtures'
import { call, createGroup, draw, join, pageAs, signUp } from './helpers'

// Demo moments: open the gift after the draw; the reveal with arrows, one by one, and a shareable year card.
test('open the gift, reveal one by one, share the year', async ({ browser }) => {
  const [org, ali, gul] = await Promise.all(['Организатор', 'Али', 'Гуля'].map((n) => signUp(n)))
  const g = await createGroup(org, 'Новый год в офисе', { draw: 2_000, gift: 3_000 })
  await join(ali, g)
  await join(gul, g)
  await draw(org, g)
  const names = new Map([[org.id, 'Организатор'], [ali.id, 'Али'], [gul.id, 'Гуля']])
  const mine = await call<{ user_id: string }>(`/groups/${g.id}/my-recipient`, { token: ali.token })

  // the gift box: nothing about the pair until the tap
  const page = await pageAs(browser, ali)
  await page.goto(`/g/${g.id}`)
  const box = page.locator('.gift-open')
  await expect(box.getByRole('heading', { name: 'Жеребьевка прошла!' })).toBeVisible()
  await expect(box).not.toContainText(names.get(mine.user_id)!)
  await page.getByRole('button', { name: 'Открыть подарок' }).click()
  await expect(box.getByText('Вы Тайный Санта для')).toBeVisible()
  await expect(box.getByRole('heading', { name: names.get(mine.user_id)! })).toBeVisible()
  await box.getByRole('link', { name: 'Посмотреть вишлист' }).click()
  await expect(page).toHaveURL(/\/recipient$/)
  await page.goto(`/g/${g.id}`)
  await expect(page.locator('.gift-open')).toHaveCount(0) // opened once per device

  // the reveal
  await call(`/groups/${g.id}/reveal/vote-start`, { method: 'POST', token: org.token })
  for (const u of [org, gul]) await call(`/groups/${g.id}/reveal/vote`, { token: u.token, body: { vote: true } })
  for (const u of [org, gul]) {
    await call(`/groups/${g.id}/feed/best`, { method: 'PUT', token: u.token, body: { giver_id: ali.id } })
  }
  await page.goto(`/g/${g.id}/reveal`)
  await expect(page.locator('.circle-arrows > path')).toHaveCount(3)

  const card = page.getByRole('region', { name: 'Итоги года' })
  await expect(card).toContainText('Новый год в офисе')
  await expect(card).toContainText('Лучший подарок года')
  await expect(card).toContainText(`Али → ${names.get(mine.user_id)}`)
  const download = page.waitForEvent('download')
  await card.getByRole('button', { name: 'Поделиться итогами' }).click()
  expect((await download).suggestedFilename()).toMatch(/^santa-\d{4}\.png$/)

  await page.getByRole('button', { name: 'Раскрыть по одному' }).click()
  const show = page.getByRole('dialog', { name: 'Раскрытие по одному' })
  for (let i = 0; i < 3; i++) {
    await expect(show).toContainText(`${i + 1} / 3`)
    await expect(show).toContainText('получил(а) подарок от...')
    await show.getByRole('button', { name: 'Показать Санту' }).click()
    await show.getByRole('button', { name: i < 2 ? 'Дальше' : 'Готово' }).click()
  }
  await expect(show).toHaveCount(0)
})
