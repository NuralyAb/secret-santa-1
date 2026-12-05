import { CoverageReport } from 'monocart-coverage-reports'
import { coverageOn, coverageOptions } from './coverage'

export default async function globalTeardown() {
  if (coverageOn) await new CoverageReport(coverageOptions).generate()
}
