import { CoverageReport } from 'monocart-coverage-reports'
import { coverageOn, coverageOptions } from './coverage'

export default async function globalSetup() {
  if (coverageOn) new CoverageReport(coverageOptions).cleanCache()
}
