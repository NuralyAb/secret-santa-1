import { expect, test } from './fixtures'
import { call, createGroup, join, pageAs, signUp } from './helpers'

// Spec 033 (N19): an office party on a shared screen: QR to join, the draw, the vote, the reveal one by one.
test('live event on the big screen', async ({ browser }) => {
  const [org, ali, gul] = await Promise.all(['Организатор', 'Али', 'Гуля'].map((n) => signUp(n)))
  const g = await createGroup(org, 'Корпоратив', { draw: 2_000, gift: 3_000 })

  // AC 1: not the organizer, back to the group
  const aliPage = await pageAs(browser, ali)
  await join(ali, g)
  await aliPage.goto(`/live/${g.id}`)
  await expect(aliPage).toHaveURL(new RegExp(`/g/${g.id}$`))

  const page = await pageAs(browser, org)
  await page.setViewportSize({ width: 1600, height: 900 })
  await page.goto(`/g/${g.id}`)
  await page.getByRole('link', { name: 'Режим мероприятия' }).click()
  const screen = page.getByRole('main', { name: 'Режим мероприятия' })
  await expect(screen.getByRole('heading', { name: 'Сканируйте и вступайте' })).toBeVisible()
  await expect(screen.getByRole('img', { name: 'QR-код приглашения' }).locator('svg')).toBeVisible()
  await expect(screen.getByRole('button', { name: 'Провести жеребьевку' })).toBeDisabled() // AC 3: 2 members

  // AC 2: a guest joins on the phone, the screen shows them without a reload
  await join(gul, g)
  await expect(screen.locator('.live-face', { hasText: 'Гуля' })).toBeVisible()
  await expect(screen.locator('.live-count')).toContainText('3')

  // AC 3: the draw on the screen, no pairs there
  await screen.getByRole('button', { name: 'Провести жеребьевку' }).click()
  await expect(screen.getByRole('heading', { name: 'Жеребьевка прошла!' })).toBeVisible()
  for (const name of ['Али', 'Гуля']) await expect(screen).not.toContainText(name)

  // AC 4: the vote on the phones, the counter on the screen
  await screen.getByRole('button', { name: 'Открыть голосование за раскрытие' }).click()
  await expect(screen.locator('.live-big')).toHaveText('0 / 2')
  await call(`/groups/${g.id}/reveal/vote`, { token: ali.token, body: { vote: true } })
  await expect(screen.locator('.live-big')).toHaveText('1 / 2')
  await call(`/groups/${g.id}/reveal/vote`, { token: gul.token, body: { vote: true } })

  // revealed: the circle, one by one, the year card
  await expect(screen.getByRole('heading', { name: 'Кто кому дарил' })).toBeVisible()
  await expect(page.locator('.live .circle-arrows > path')).toHaveCount(3)
  await expect(screen.getByRole('region', { name: 'Итоги года' })).toContainText('Корпоратив')
  await screen.getByRole('button', { name: 'Раскрыть по одному' }).click()
  const show = page.getByRole('dialog', { name: 'Раскрытие по одному' })
  await expect(show).toContainText('1 / 3')
  await show.getByRole('button', { name: 'Закрыть' }).click()
  await expect(show).toHaveCount(0)
})
