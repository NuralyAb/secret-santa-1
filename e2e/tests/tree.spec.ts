import { expect, test } from './fixtures'
import { call, createGroup, draw, join, pageAs, signUp } from './helpers'

// Spec 034 (N20): the living tree on the group screen, counts only, for every member.
test('living tree lights up as Santas buy and wrap', async ({ browser }) => {
  const [org, ali, gul] = await Promise.all(['Организатор', 'Али', 'Гуля'].map((n) => signUp(n)))
  const g = await createGroup(org, 'Елка')
  await join(ali, g)
  await join(gul, g)

  // Before the draw: one ornament per member
  const page = await pageAs(browser, gul)
  await page.goto(`/g/${g.id}`)
  const tree = page.getByRole('region', { name: 'Елка группы' })
  await expect(tree).toContainText('Игрушек на елке: 3')

  await draw(org, g)
  await call(`/groups/${g.id}/status/bought`, { method: 'POST', token: ali.token })
  await call(`/groups/${g.id}/status/wrapped`, { method: 'POST', token: org.token })

  // AC 8: the tree (3D or flat) with counts, and no names on it
  await page.reload()
  await expect(tree.getByRole('img', { name: 'Елка группы: горят 2 из 3, упакованы 1, получены 0' })).toBeVisible()
  await expect(tree.locator('canvas, .tree-flat').first()).toBeVisible()
  await expect(tree.locator('.tree-stats')).toContainText('2/3')
  for (const name of ['Али', 'Организатор']) await expect(tree).not.toContainText(name)

  // AC 9: fits 360 px
  await page.setViewportSize({ width: 360, height: 780 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360)
})
