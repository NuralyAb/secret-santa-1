import type { CoverageReportOptions } from 'monocart-coverage-reports'

/** Web coverage from the e2e run (E2E_COVERAGE=1): V8 coverage straight from Chromium,
 *  mapped back to apps/web/src through Vite's source maps, written as lcov for SonarQube. */
export const coverageOn = !!process.env.E2E_COVERAGE

// generated translation tables: data, not logic (also excluded from Sonar analysis)
const DICTS = /\/src\/lib\/i18n\/(en|kk)\.ts/

/** http://localhost:5180/src/app/App.tsx?t=1 or localhost-5180/src/app/App.tsx -> apps/web/src/app/App.tsx */
function repoPath(where: unknown): string | null {
  if (typeof where !== 'string') return null
  const m = where.split('?')[0].match(/\/(src\/.+)$/)
  return m ? `apps/web/${m[1]}` : null
}

export const coverageOptions: CoverageReportOptions = {
  name: 'SantaMatch web (e2e)',
  outputDir: './coverage',
  reports: ['lcovonly', 'console-summary'],
  // only our TypeScript modules served by the Vite dev server: no dependencies, styles or dictionaries
  entryFilter: (entry) => /\/src\/.*\.tsx?(\?|$)/.test(entry.url) && !DICTS.test(entry.url),
  // in dev every module maps to exactly one source file, so the module URL gives its repository path
  // (original sources carry their module in distFile, the module itself in url)
  sourcePath: (filePath, info) => repoPath(info.distFile) ?? repoPath(info.url) ?? filePath,
}
