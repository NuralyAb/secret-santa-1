import { expect, test } from '@playwright/test'
import { createGroup, join, pageAs, signUp } from './helpers'

// Specs 002-004: join by link, draw, every Santa sees exactly one other member, nobody sees themselves.
test('join by invite, draw, each Santa sees one other member', async ({ browser }) => {
  const org = await signUp('Нурдин')
  const [anna, boris, vika] = await Promise.all([signUp('Анна'), signUp('Борис'), signUp('Вика')])
  const g = await createGroup(org)
  await join(anna, g)
  await join(boris, g)

  // the last member joins through the real invite screen
  const vikaPage = await pageAs(browser, vika)
  await vikaPage.goto(`/join/${g.code}`)
  await vikaPage.getByRole('button', { name: 'Вступить', exact: true }).click()
  await expect(vikaPage).toHaveURL(new RegExp(`/g/${g.id}$`))

  const orgPage = await pageAs(browser, org)
  await orgPage.goto(`/g/${g.id}`)
  await expect(orgPage.getByText('Участники (4)')).toBeVisible()
  await orgPage.getByRole('button', { name: 'Провести жеребьевку сейчас' }).click()
  await expect(orgPage.getByRole('link', { name: 'Кому я дарю' })).toBeVisible()

  const everyone = [org, anna, boris, vika]
  const names = everyone.map((u) => u.name)
  const seen: string[] = []
  for (const u of everyone) {
    const p = u === vika ? vikaPage : u === org ? orgPage : await pageAs(browser, u)
    await p.goto(`/g/${g.id}/recipient`)
    const name = (await p.getByRole('heading', { level: 2 }).first().textContent())?.trim() ?? ''
    expect(names).toContain(name)
    expect(name).not.toBe(u.name)
    seen.push(name)
  }
  expect(new Set(seen).size).toBe(everyone.length) // a cycle: every member gets exactly one gift
})
