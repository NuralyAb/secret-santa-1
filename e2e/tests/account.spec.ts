import type { Page } from '@playwright/test'
import { expect, test } from './fixtures'
import { pageAs, signUp } from './helpers'

/** Walk the gift quiz (spec 012): pick an answer on every step, step back once, finish. */
async function answerQuiz(page: Page) {
  const title = page.locator('.topbar h1')
  await expect(title).toHaveText(/Вопрос 1 из \d+/)
  const total = Number((await title.textContent())?.match(/из (\d+)/)?.[1])
  for (let n = 1; n <= total; n++) {
    await expect(title).toHaveText(`Вопрос ${n} из ${total}`)
    const options = page.locator('.option')
    const chips = page.locator('.stack .chips .chip')
    const text = page.locator('textarea')
    if (await options.count()) {
      await options.first().click()
      if (n < total) continue // a single choice moves on by itself
    } else if (await chips.count()) {
      await chips.nth(0).click()
      await chips.nth(1).click()
      await chips.nth(1).click() // off again
      const allergies = page.getByPlaceholder('Аллергии, если есть')
      if (await allergies.count()) await allergies.fill('орехи')
    } else if (await text.count()) {
      await text.fill('Билет на концерт')
    }
    if (n === total) break
    if (n === 2) {
      // back and forward again keeps the answer
      await page.getByRole('button', { name: 'Назад' }).last().click()
      await expect(title).toHaveText(`Вопрос 1 из ${total}`)
      await page.getByRole('button', { name: 'Дальше' }).click()
      await expect(title).toHaveText(`Вопрос 2 из ${total}`)
    }
    await page.getByRole('button', { name: /^(Дальше|Пропустить)$/ }).click()
  }
  await page.getByRole('button', { name: 'Узнать результат' }).click()
}

// Spec 012: a guest takes the quiz before signing up and is offered to save the result.
test('guest takes the gift quiz and sees the result', async ({ page }) => {
  await page.goto('/quiz')
  await answerQuiz(page)
  await expect(page.locator('.topbar h1')).toHaveText('Ваш подарочный тип')
  await expect(page.getByRole('link', { name: 'Сохранить и войти' })).toBeVisible()
})

// Specs 001, 012, 021: create a group from a template, then the profile: name, language, theme,
// gift profile and its visibility, password, sign out.
test('new group from a template, then profile settings', async ({ browser }) => {
  const me = await signUp('Мадина')
  const page = await pageAs(browser, me)

  await page.goto('/new')
  await page.locator('.tpl').first().click()
  await expect(page.locator('.note.small')).toBeVisible() // the template's hint
  await page.locator('.chips .chip').first().click() // budget preset
  await page.getByLabel('Валюта').selectOption('USD')
  await page.getByLabel('Название').fill('Наш офис')
  await page.getByRole('button', { name: 'Создать группу' }).click()
  await expect(page).toHaveURL(/\/g\/[\w-]+$/)
  await expect(page.getByText('Наш офис').first()).toBeVisible()

  // the quiz, signed in this time: the profile is saved to the account
  await page.goto('/quiz')
  await answerQuiz(page)
  await expect(page.getByRole('button', { name: 'Готово' })).toBeVisible()

  await page.goto('/profile')
  const name = page.getByLabel('Имя, которое видят участники')
  await name.fill('Мадина К.')
  await page.getByRole('button', { name: 'Сохранить', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Сохранено' })).toBeVisible()

  await page.getByRole('button', { name: 'Темная' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')

  const visible = page.getByRole('checkbox', { name: 'Показывать профиль моему Санте' })
  await expect(visible).toBeChecked()
  await visible.click() // controlled: flips once the server saved it
  await expect(visible).not.toBeChecked()

  await page.getByLabel('Новый пароль').fill('correct horse battery')
  await page.getByRole('button', { name: 'Задать пароль' }).click()
  await expect(page.getByRole('button', { name: 'Пароль сохранен' })).toBeVisible()
  await expect(page.getByLabel('Текущий пароль')).toBeVisible()
  await page.getByLabel('Текущий пароль').fill('wrong password')
  await page.getByLabel('Новый пароль').fill('another long password')
  await page.getByRole('button', { name: 'Сменить пароль' }).click()
  await expect(page.locator('.error')).toBeVisible()

  await page.locator('.chips').first().getByRole('button', { name: 'English' }).click()
  await expect(page.locator('.topbar h1')).toHaveText('Profile')
  await page.getByRole('button', { name: 'Русский' }).click()
  await expect(page.locator('.topbar h1')).toHaveText('Профиль')

  await page.getByRole('button', { name: 'Выйти' }).click()
  await expect(page).toHaveURL(/\/$/)
})

// Spec 009: deleting the account signs out and the old token stops working.
test('delete account', async ({ browser }) => {
  const me = await signUp('Временный')
  const page = await pageAs(browser, me) // accepts the confirm()
  await page.goto('/profile')
  await page.getByRole('button', { name: 'Удалить аккаунт' }).click()
  await expect(page).toHaveURL(/\/$/)
  const r = await fetch('http://localhost:8010/me', { headers: { Authorization: `Bearer ${me.token}` } })
  expect(r.ok).toBe(false)
})
