import { test as base } from '@playwright/test'
import type { BrowserContext, Page } from '@playwright/test'
import { CoverageReport } from 'monocart-coverage-reports'
import { coverageOn, coverageOptions } from '../coverage'

const tracked: Page[] = []
const contexts: BrowserContext[] = []

/** A context the test opened itself: closed when the test ends, so its pages stop polling the API. */
export function closeAfterTest(ctx: BrowserContext) {
  contexts.push(ctx)
}

/** Start JS coverage on a page before it loads anything (no-op unless E2E_COVERAGE=1).
 *  goto and reload replace the document, and Chromium drops the old document's counters with it,
 *  so both save what was counted so far before they run. */
export async function track(page: Page) {
  if (!coverageOn) return
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
  tracked.push(page)
  const goto = page.goto.bind(page)
  const reload = page.reload.bind(page)
  page.goto = async (...args) => {
    await flushCoverage(page)
    return goto(...args)
  }
  page.reload = async (...args) => {
    await flushCoverage(page)
    return reload(...args)
  }
}

/** Save coverage before something reloads the page: Chromium drops the counters of the old document. */
export async function flushCoverage(page: Page) {
  if (!coverageOn) return
  const entries = await page.coverage.stopJSCoverage()
  if (entries.length) await new CoverageReport(coverageOptions).add(entries)
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
}

/** Every test: track the default page, then hand all pages' coverage to the report cache
 *  and close the contexts the test opened. */
export const test = base.extend<{ coverage: void }>({
  coverage: [
    async ({ page }, use) => {
      await track(page)
      await use()
      const pages = tracked.splice(0)
      for (const p of pages) {
        if (p.isClosed()) continue
        const entries = await p.coverage.stopJSCoverage()
        if (entries.length) await new CoverageReport(coverageOptions).add(entries)
      }
      for (const ctx of contexts.splice(0)) await ctx.close()
    },
    { auto: true },
  ],
})

export { expect } from '@playwright/test'
