import { expect, test } from '@playwright/test'
import { createGroup, draw, join, pageAs, recipientOf, signUp } from './helpers'

// Spec 028 (N14): a Santa gives up, the organizer hands the pair to a backup without learning the pair.
test('give up, organizer rescues, backup takes over the receiver', async ({ browser }) => {
  const org = await signUp('Организатор')
  const members = await Promise.all(['Алия', 'Берик', 'Сауле', 'Данияр'].map((n) => signUp(n)))
  const g = await createGroup(org)
  for (const m of members) await join(m, g)
  const backup = members[3]

  // the backup opts in through the group screen before the draw
  const backupPage = await pageAs(browser, backup)
  await backupPage.goto(`/g/${g.id}`)
  const toggle = backupPage.getByRole('checkbox', { name: /Готов быть запасным Сантой/ })
  await toggle.check()
  await expect(toggle).toBeChecked()

  await draw(org, g)

  // a Santa whose receiver is not the backup, so the backup can legally take the pair
  let quitter = members[0]
  let receiver = ''
  for (const m of members.slice(0, 3)) {
    const r = await recipientOf(m, g)
    if (r.user_id !== backup.id) {
      quitter = m
      receiver = r.name
      break
    }
  }
  expect(receiver).not.toBe('')

  const quitterPage = await pageAs(browser, quitter)
  await quitterPage.goto(`/g/${g.id}/recipient`)
  await quitterPage.getByRole('button', { name: 'Не успеваю подарить' }).click()
  await expect(quitterPage.getByText('Вы сказали, что не успеваете')).toBeVisible()

  const orgPage = await pageAs(browser, org)
  await orgPage.goto(`/g/${g.id}`)
  await expect(orgPage.getByText('Подарков под угрозой: 1')).toBeVisible()
  await orgPage.getByRole('button', { name: 'Передать запасным' }).click()
  await expect(orgPage.getByText('Передано запасным: 1. Все подарки под защитой.')).toBeVisible()

  await backupPage.goto(`/g/${g.id}`)
  await expect(backupPage.getByText('Вы спасаете')).toBeVisible()
  const card = backupPage.locator('.card', { hasText: 'Этот участник ждет подарок' })
  await expect(card.getByText(receiver, { exact: true })).toBeVisible()
  await card.getByRole('button', { name: 'Я купил подарок' }).click()
  await expect(card.getByRole('button', { name: 'Куплен. Отменить' })).toBeVisible()

  // the old Santa loses the pair and is told why, nothing more
  await quitterPage.goto(`/g/${g.id}/recipient`)
  await expect(quitterPage.getByText('Ваш получатель передан запасному Санте')).toBeVisible()
  await expect(quitterPage.getByText(receiver, { exact: true })).toHaveCount(0)
})
