import { expect, test } from './fixtures'
import { call, createGroup, draw, join, pageAs, signUp } from './helpers'

// Anonymity explained (from demo feedback): a public page linked from the landing.
test('anonymity page from the landing', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('link', { name: 'Почему никто не узнает, кто ваш Санта' }).click()
  await expect(page).toHaveURL(/\/anonymity$/)
  await expect(page.getByRole('heading', { name: 'Почему никто не узнает, кто ваш Санта' })).toBeVisible()
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(8)
  await expect(page.getByRole('heading', { name: 'Пару знает только Санта' })).toBeVisible()
})

// Specs 031 (N17), 032 (N18): rate each other after the gift, badges on home and profile,
// then stars and badges in the reveal.
test('mutual rating, badges, and both in the reveal', async ({ browser }) => {
  const [org, ali, gul] = await Promise.all(['Организатор', 'Али', 'Гуля'].map((n) => signUp(n)))
  const g = await createGroup(org, 'Оценки', { draw: 2_000, gift: 3_000 })
  await join(ali, g)
  await join(gul, g)
  await draw(org, g)
  const people = [org, ali, gul]
  const santaOf = async (receiverId: string) => {
    for (const u of people) {
      const r = await call<{ user_id: string }>(`/groups/${g.id}/my-recipient`, { token: u.token })
      if (r.user_id === receiverId) return u
    }
    throw new Error('no santa')
  }
  const santa = await santaOf(ali.id)

  // Ali received the gift: rate it, with thanks, and allow the stars in the feed
  const aliPage = await pageAs(browser, ali)
  await aliPage.goto(`/g/${g.id}`)
  await aliPage.getByRole('button', { name: 'Я получил подарок' }).click()
  const card = aliPage.locator('.card', { has: aliPage.getByRole('heading', { name: 'Оцените подарок' }) })
  await expect(card).toBeVisible()
  await card.getByRole('radio', { name: '5 из 5' }).click()
  await card.getByPlaceholder('Пара слов спасибо (необязательно)').fill('Плед просто чудесный!')
  await card.getByRole('checkbox', { name: 'Показать звезды в ленте после раскрытия' }).check()
  await card.getByRole('button', { name: 'Отправить оценку' }).click()
  await expect(card.getByRole('button', { name: 'Изменить оценку' })).toBeVisible()

  // the Santa sees the thanks, rates the hints with stars and tags only
  const santaPage = await pageAs(browser, santa)
  await santaPage.goto(`/g/${g.id}/recipient`)
  await expect(santaPage.getByText('Али оценил(а) ваш подарок')).toBeVisible()
  await expect(santaPage.getByText('"Плед просто чудесный!"')).toBeVisible()
  await santaPage.getByRole('radio', { name: '4 из 5' }).click()
  await santaPage.getByRole('button', { name: 'Вишлист попал в точку' }).click()
  await santaPage.getByRole('button', { name: 'Отправить оценку' }).click()
  await expect(santaPage.getByRole('button', { name: 'Изменить оценку' })).toBeVisible()

  // from gift day Ali sees the Santa's note, without a name
  await aliPage.reload()
  await expect(aliPage.getByText('Ваш Санта поблагодарил вас за подсказки')).toBeVisible()
  await expect(aliPage.getByText('Вишлист попал в точку')).toBeVisible()

  // a new badge on home, the collection in the profile
  await aliPage.goto('/')
  await expect(aliPage.getByText('Новый значок')).toBeVisible()
  await aliPage.locator('.new-badge').click()
  await expect(aliPage).toHaveURL(/\/profile$/)
  await expect(aliPage.getByRole('listitem', { name: 'Благодарный: получен' })).toBeVisible()
  await expect(aliPage.getByText('Эльф-стажер')).toBeVisible()
  await aliPage.goto('/')
  await expect(aliPage.getByText('Новый значок')).toHaveCount(0) // seen

  // reveal: Ali's stars in the feed, Ali's badge under the name
  await call(`/groups/${g.id}/reveal/vote-start`, { method: 'POST', token: org.token })
  for (const u of [org, gul]) await call(`/groups/${g.id}/reveal/vote`, { token: u.token, body: { vote: true } })
  await aliPage.goto(`/g/${g.id}/reveal`)
  await expect(aliPage.locator('.topbar h1')).toHaveText('Кто кому дарил')
  const aliGift = aliPage.locator('.card', { hasText: 'подарил(а) Али' })
  await expect(aliGift.getByRole('img', { name: 'Оценка получателя: 5 / 5' })).toBeVisible()
  // the circle is decorative (aria-hidden), the feed line carries the same badge for screen readers
  await expect(aliPage.locator('.circle .badge-icons [aria-label="Благодарный"]')).toBeVisible()
  await expect(aliPage.locator('.card', { hasText: 'Али' }).getByRole('img', { name: 'Благодарный' }).first()).toBeVisible()
})
