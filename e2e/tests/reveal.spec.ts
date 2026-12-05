import { expect, test } from './fixtures'
import { call, createGroup, draw, join, pageAs, signUp } from './helpers'

// Specs 014, 019 (N5): on gift day the group votes to reveal; then the circle of Santas and the feed.
test('reveal vote, the circle of Santas, reactions and best gift', async ({ browser }) => {
  const [org, ali, gul] = await Promise.all(['Организатор', 'Али', 'Гуля'].map((n) => signUp(n)))
  // the gift day comes a few seconds into the test, so the vote can open
  const g = await createGroup(org, 'Раскрытие', { draw: 2_000, gift: 3_000 })
  await join(ali, g)
  await join(gul, g)
  await draw(org, g)

  const page = await pageAs(browser, ali)
  await page.goto(`/g/${g.id}/reveal`)
  await expect(page.getByText('Голосование еще не началось.')).toBeVisible()

  await expect
    .poll(async () => {
      try {
        await call(`/groups/${g.id}/reveal/vote-start`, { method: 'POST', token: org.token })
        return true
      } catch {
        return false // still before gift_at
      }
    }, { timeout: 10_000 })
    .toBe(true)

  await page.reload()
  await page.getByRole('button', { name: 'Нет' }).click()
  await expect(page.getByText('Голоса: за 0, против 1, всего участников 3.')).toBeVisible()

  await call(`/groups/${g.id}/reveal/vote`, { token: gul.token, body: { vote: true } })
  await page.getByRole('button', { name: 'Да, раскрыть' }).click() // 2 of 3: a majority
  await expect(page.locator('.topbar h1')).toHaveText('Кто кому дарил')
  await expect(page.locator('.circle .node')).toHaveCount(3)

  await expect(page.getByText('Лента подарков')).toBeVisible()
  const cards = page.locator('.card', { has: page.getByRole('button', { name: 'Нравится' }) })
  await expect(cards).toHaveCount(3)
  const like = cards.first().getByRole('button', { name: 'Нравится' })
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'true')
  await like.click()
  await expect(like).toHaveAttribute('aria-pressed', 'false')

  // a vote for the best gift: a member cannot vote for their own gift
  const best = page.getByRole('button', { name: /Лучший/ }).first()
  await best.click()
  await expect(page.getByRole('button', { name: /Ваш голос/ })).toBeVisible()
  await expect(page.getByText('Лучший подарок группы')).toBeVisible()
})
