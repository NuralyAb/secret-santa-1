import { expect, test } from './fixtures'
import { call, createGroup, join, pageAs, signUp } from './helpers'

// Spec 005: before the draw the organizer edits the group, sets exclusions and families, removes a member.
test('organizer edits settings, exclusions and families, removes a member', async ({ browser }) => {
  const org = await signUp('Организатор')
  const [aru, bek, dana] = await Promise.all(['Ару', 'Бек', 'Дана'].map((n) => signUp(n)))
  const g = await createGroup(org)
  for (const m of [aru, bek, dana]) await join(m, g)

  const page = await pageAs(browser, org) // accepts the confirm() before removing
  await page.goto(`/g/${g.id}/settings`)
  await expect(page.locator('.topbar h1')).toHaveText('Настройки группы')

  await page.getByLabel('Название').fill('Офис, 3 этаж')
  await page.getByLabel('До').fill('12000')
  await page.getByRole('button', { name: 'Сохранить' }).click()
  await expect(page.getByRole('button', { name: 'Сохранено' })).toBeVisible()

  await page.getByLabel('Первый участник').selectOption({ label: 'Ару' })
  await page.getByLabel('Второй участник').selectOption({ label: 'Бек' })
  await page.getByRole('button', { name: 'Добавить исключение' }).click()
  const pair = page.getByText(/^(Ару и Бек|Бек и Ару)$/) // the API keeps pairs in its own order
  await expect(pair).toBeVisible()
  await expect(page.getByText('Жеребьевка с такими ограничениями возможна.')).toBeVisible()

  // one family: Бек and Дана cannot give to each other either. Two quick edits on a slow network:
  // each save sends the whole map, so the second must not erase the first (it once did).
  await page.route('**/exclusions', async (r) => {
    if (r.request().method() === 'PUT') await new Promise((ok) => setTimeout(ok, 300))
    await r.fallback()
  })
  await page.getByLabel('Семья для Бек').fill('Сейтовы')
  await page.getByLabel('Семья для Дана').fill('Сейтовы') // blurs Бек while Дана is typed
  await page.getByLabel('Семья для Дана').blur()
  await expect.poll(async () => {
    const ex = await call<{ families: Record<string, string | null> }>(`/groups/${g.id}/exclusions`, { token: org.token })
    return [ex.families[bek.id], ex.families[dana.id]]
  }).toEqual(['Сейтовы', 'Сейтовы'])
  await page.unroute('**/exclusions')
  for (const who of ['Бек', 'Дана']) await expect(page.getByLabel(`Семья для ${who}`)).toHaveValue('Сейтовы')
  const ex = await call<{ families: Record<string, string | null> }>(`/groups/${g.id}/exclusions`, { token: org.token })
  expect(ex.families[bek.id]).toBe('Сейтовы')
  expect(ex.families[dana.id]).toBe('Сейтовы')

  await page.getByRole('button', { name: 'Удалить исключение' }).click()
  await expect(pair).toHaveCount(0)

  await page.getByRole('button', { name: 'Удалить Ару' }).click()
  await expect(page.getByLabel('Семья для Ару')).toHaveCount(0)

  const detail = await call<{ title: string; budget_max: number; members: unknown[] }>(`/groups/${g.id}`, { token: org.token })
  expect(detail.title).toBe('Офис, 3 этаж')
  expect(detail.budget_max).toBe(12000)
  expect(detail.members).toHaveLength(3)
})
