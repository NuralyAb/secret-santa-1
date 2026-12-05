import { test as base } from '@playwright/test'
import type { Page } from '@playwright/test'
import { CoverageReport } from 'monocart-coverage-reports'
import { coverageOn, coverageOptions } from '../coverage'

const tracked: Page[] = []

/** Start JS coverage on a page before it loads anything (no-op unless E2E_COVERAGE=1). */
export async function track(page: Page) {
  if (!coverageOn) return
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
  tracked.push(page)
}

/** Save coverage before something reloads the page: Chromium drops the counters of the old document. */
export async function flushCoverage(page: Page) {
  if (!coverageOn) return
  const entries = await page.coverage.stopJSCoverage()
  if (entries.length) await new CoverageReport(coverageOptions).add(entries)
  await page.coverage.startJSCoverage({ resetOnNavigation: false })
}

/** Every test: track the default page, then hand all pages' coverage to the report cache. */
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
    },
    { auto: true },
  ],
})

export { expect } from '@playwright/test'
