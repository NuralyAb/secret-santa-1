import { expect, test } from './fixtures'
import { call, createGroup, draw, join, pageAs, signUp, type Group, type User } from './helpers'

/** A drawn group of three; returns a Santa and the member they give to. */
async function drawnTrio(): Promise<{ g: Group; santa: User; receiver: User }> {
  const people = await Promise.all(['Ержан', 'Камила', 'Луиза'].map((n) => signUp(n)))
  const g = await createGroup(people[0])
  for (const p of people.slice(1)) await join(p, g)
  await draw(people[0], g)
  const santa = people[0]
  const { user_id } = await call<{ user_id: string }>(`/groups/${g.id}/my-recipient`, { token: santa.token })
  return { g, santa, receiver: people.find((p) => p.id === user_id)! }
}

// Specs 006, 016: the receiver fills the wishlist; a shop link fills the form.
test('wishlist: add from a shop link, mark over budget, sizes, delete', async ({ browser }) => {
  const me = await signUp('Сабина')
  const other = await createGroup(me, 'Друзья')
  await call(`/groups/${other.id}/wishlist/items`, { token: me.token, body: { title: 'Плед', url: null, price: 7000, comment: null, image_url: null } })
  const g = await createGroup(me, 'Офис')
  const page = await pageAs(browser, me)

  // the API would fetch a real shop page: answer for it
  let previews = 0
  await page.route('**/link-preview', (r) => {
    previews++
    return r.fulfill({
      json: previews === 1
        ? { title: 'Кружка с оленем', price: 4500, currency: 'KZT', image_url: null }
        : { title: null, price: null, currency: null, image_url: null },
    })
  })

  await page.goto(`/g/${g.id}/wishlist`)
  await expect(page.getByText('Пока пусто. Добавьте пару идей, Санте будет проще.')).toBeVisible()

  // an empty wishlist can be copied from another group
  await page.getByRole('button', { name: 'Друзья' }).click()
  await expect(page.getByText('Плед')).toBeVisible()

  const link = page.getByPlaceholder('Ссылка на товар: Kaspi, Wildberries, Ozon')
  await link.fill('https://shop.example.com/mug')
  await link.blur()
  await expect(page.getByPlaceholder('Что хочется')).toHaveValue('Кружка с оленем')
  await expect(page.getByPlaceholder('Цена, KZT')).toHaveValue('4500')
  await page.getByPlaceholder('Комментарий: цвет, размер, модель').fill('Красная')
  await page.getByRole('button', { name: 'Добавить', exact: true }).click()
  await expect(page.getByText('Кружка с оленем')).toBeVisible()
  await expect(page.getByText('Красная')).toBeVisible()

  // a link the API cannot read: fill by hand, price above the budget
  await link.fill('https://shop.example.com/unknown')
  await link.blur()
  await expect(page.getByText('Не получилось прочитать страницу, заполните поля вручную.')).toBeVisible()
  await page.getByPlaceholder('Что хочется').fill('Кофемашина')
  await page.getByPlaceholder('Цена, KZT').fill('90000')
  await expect(page.getByText('Это дороже бюджета группы. Санта может не уложиться.')).toBeVisible()
  await page.getByRole('button', { name: 'Добавить', exact: true }).click()
  await expect(page.getByText('Выше бюджета')).toBeVisible()

  await page.getByLabel('Что мне точно не дарить').fill('Свечи')
  await page.getByPlaceholder('Одежда M, обувь 39').fill('M, 38')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('button', { name: 'Сохранено' })).toBeVisible()

  await page.locator('.list-item', { hasText: 'Кофемашина' }).getByRole('button', { name: 'Удалить' }).click()
  await expect(page.getByText('Кофемашина')).toHaveCount(0)

  const wl = await call<{ items: { title: string }[]; sizes: string }>(`/groups/${g.id}/wishlist`, { token: me.token })
  expect(wl.items.map((i) => i.title).sort()).toEqual(['Кружка с оленем', 'Плед'])
  expect(wl.sizes).toBe('M, 38')
})

// Specs 006, 024 (N3), 026 (N12): anonymous chat with quick questions and the spoiler check.
test('chat: quick question, answers, spoiler warning', async ({ browser }) => {
  const { g, santa, receiver } = await drawnTrio()

  const santaPage = await pageAs(browser, santa)
  await santaPage.goto(`/g/${g.id}/chat/recipient`)
  await expect(santaPage.locator('.topbar h1')).toHaveText('Чат с подопечным')
  await expect(santaPage.getByText('Сообщений пока нет')).toBeVisible()
  const quick = santaPage.getByLabel('Быстрые вопросы')
  await quick.getByRole('button', { name: 'Чай или кофе?' }).click()
  await quick.getByRole('button', { name: 'Любишь сладкое?' }).click()
  await expect(quick.getByRole('button', { name: 'Чай или кофе?' })).toHaveCount(0) // asked once

  // a message that names the Santa: warned, fixed, then sent anyway
  const box = santaPage.getByLabel('Сообщение')
  await box.fill('Привет, это я, угадай!')
  await santaPage.getByRole('button', { name: 'Отправить' }).click()
  await expect(santaPage.getByText('Сообщение может вас выдать')).toBeVisible()
  await expect(santaPage.getByText('Фраза прямо говорит, кто вы')).toBeVisible()
  await santaPage.getByRole('button', { name: 'Исправить' }).click()
  await expect(santaPage.getByText('Сообщение может вас выдать')).toHaveCount(0)
  await santaPage.getByRole('button', { name: 'Отправить' }).click()
  await santaPage.getByRole('button', { name: 'Отправить все равно' }).click()
  await expect(santaPage.locator('.bubble.mine', { hasText: 'Привет, это я, угадай!' })).toBeVisible()

  await box.fill('Как настроение перед праздником?')
  await santaPage.getByRole('button', { name: 'Отправить' }).click()
  await expect(santaPage.locator('.bubble.mine', { hasText: 'Как настроение перед праздником?' })).toBeVisible()

  const recvPage = await pageAs(browser, receiver)
  await recvPage.goto(`/g/${g.id}/chat/santa`)
  await expect(recvPage.locator('.topbar h1')).toHaveText('Чат с моим Сантой')
  const tea = recvPage.locator('.bubble', { hasText: 'Чай или кофе?' })
  await tea.getByRole('button', { name: 'Кофе' }).click()
  await expect(recvPage.locator('.bubble.mine', { hasText: 'Кофе' })).toBeVisible()
  const sweets = recvPage.locator('.bubble', { hasText: 'Любишь сладкое?' })
  await sweets.getByRole('button', { name: 'Свой ответ' }).click()
  await sweets.getByRole('textbox').fill('Только горький шоколад')
  await sweets.getByRole('button', { name: 'Ответить' }).click()
  await expect(recvPage.locator('.bubble.mine', { hasText: 'Только горький шоколад' })).toBeVisible()
  await recvPage.getByLabel('Сообщение').fill('Отличное!')
  await recvPage.getByRole('button', { name: 'Отправить' }).click()
  await expect(recvPage.locator('.bubble.mine', { hasText: 'Отличное!' })).toBeVisible()

  // the Santa sees the answers on its questions (polled every 3 s)
  await expect(santaPage.locator('.bubble.mine', { hasText: 'Чай или кофе?' }).getByText('Кофе', { exact: true })).toBeVisible({ timeout: 10_000 })
  await expect(santaPage.locator('.bubble:not(.mine)', { hasText: 'Отличное!' })).toBeVisible()
})

const PHOTO = { name: 'gift.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64') }

function scoreJson(id: string, score: number, level: string, item: string) {
  return {
    id, score, level, level_label: level === 'bullseye' ? 'В яблочко' : 'Рискованно', detected_item: item,
    price_used: 8000, price_source: 'estimate',
    criteria: [
      { key: 'wishlist', weight: 30, points: 24, explanation: 'Похоже на желание из вишлиста' },
      { key: 'budget', weight: 20, points: 20, explanation: 'Цена 8000 KZT, бюджет 5000-10000 KZT.' },
    ],
    warnings: level === 'bullseye' ? [] : ['Дороже бюджета'],
    risks: ['Может не подойти размер'], tips: ['Добавьте открытку'],
    created_at: new Date().toISOString(),
  }
}

// Spec 013: score a gift photo. Without an AI key in e2e the model's answer is stubbed at the network.
test('gift score: photos, result, history, and the error when scoring is down', async ({ browser }) => {
  const { g, santa } = await drawnTrio()
  const page = await pageAs(browser, santa)

  await page.goto(`/g/${g.id}/score`)
  await expect(page.locator('.topbar h1')).toHaveText('Оценка подарка')
  const input = page.locator('input[type=file]')

  // the real API: no AI key here, so it says scoring is unavailable
  await input.setInputFiles(PHOTO)
  await page.getByRole('button', { name: 'Оценить' }).click()
  await expect(page.getByText('Оценка временно недоступна')).toBeVisible()

  await page.route('**/gift-scores', (r) => r.fulfill({ json: [scoreJson('old', 41, 'risky', 'Свеча')] }))
  await page.route('**/gift-score', (r) => r.fulfill({ status: 201, json: scoreJson('new', 88, 'bullseye', 'Плед в клетку') }))
  await page.reload()
  await expect(page.getByText('Прошлые оценки')).toBeVisible()

  await input.setInputFiles([PHOTO, { ...PHOTO, name: 'gift2.png' }])
  await expect(page.getByAltText('Фото 2')).toBeVisible()
  await page.getByRole('button', { name: 'Убрать фото' }).last().click()
  await expect(page.getByAltText('Фото 2')).toHaveCount(0)
  await page.getByPlaceholder(/Цена, KZT/).fill('8000')
  await page.getByRole('checkbox', { name: 'Показать это фото на раскрытии Сант' }).check()
  await page.getByRole('button', { name: 'Оценить' }).click()

  await expect(page.getByRole('heading', { name: 'В яблочко' })).toBeVisible()
  await expect(page.getByText('Совпадение с вишлистом').first()).toBeVisible()
  await expect(page.getByText('Добавьте открытку').first()).toBeVisible()
  await page.locator('details summary', { hasText: 'Свеча' }).click()
  await expect(page.getByText('Дороже бюджета')).toBeVisible()
})

// Spec 027 (N13): the receiver scans the code on the gift; anyone else gets a refusal.
test('claim a gift by its QR code', async ({ browser }) => {
  const { g, santa, receiver } = await drawnTrio()
  const { token } = await call<{ token: string }>(`/groups/${g.id}/handover-code`, { method: 'POST', token: santa.token })

  const santaPage = await pageAs(browser, santa)
  await santaPage.goto(`/claim/${token}`)
  await expect(santaPage.getByText('Этот код не для вас или устарел.', { exact: false })).toBeVisible()

  const page = await pageAs(browser, receiver)
  await page.goto(`/claim/${token}`)
  await expect(page.getByRole('heading', { name: 'С праздником!' })).toBeVisible()
  await page.getByRole('link', { name: 'Сказать Санте спасибо' }).click()
  await expect(page).toHaveURL(new RegExp(`/g/${g.id}/chat/santa$`))
})
