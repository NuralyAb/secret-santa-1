import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'

/** End-to-end tests: a real API on a throwaway SQLite database and the real web app.
 *  Own ports (8010, 5180), so the dev servers on 8000 and 5173 keep running. */

export const API_PORT = 8010
export const WEB_PORT = 5180
const root = path.resolve(import.meta.dirname, '..')
const tmp = path.join(import.meta.dirname, '.tmp')
// local runs use the API virtualenv; CI installs the requirements globally and sets PYTHON=python
const python = process.env.PYTHON ?? path.join(root, 'apps/api/.venv/bin/python')

export default defineConfig({
  testDir: './tests',
  globalSetup: './global-setup.ts',
  globalTeardown: './global-teardown.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    locale: 'ru-RU',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Pixel 7'], browserName: 'chromium' } }],
  webServer: [
    {
      command: `rm -rf "${tmp}" && mkdir -p "${tmp}" && "${python}" -m uvicorn app.main:app --port ${API_PORT}`,
      cwd: path.join(root, 'apps/api'),
      url: `http://localhost:${API_PORT}/openapi.json`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: {
        DATABASE_URL: `sqlite:///${tmp}/e2e.db`,
        UPLOAD_DIR: `${tmp}/uploads`,
        DEV_LOGIN: '1',
        SCHEDULER_ENABLED: '0',
        CORS_ORIGINS: `http://localhost:${WEB_PORT}`,
        PUBLIC_WEB_URL: `http://localhost:${WEB_PORT}`,
        ANTHROPIC_API_KEY: '',
        // apps/api/.env may hold real keys or empty values: e2e sets everything it relies on
        OPENAI_API_KEY: '', // e2e expects scoring to be unavailable
        JWT_SECRET: 'e2e-only-secret-at-least-32-characters-long',
      },
    },
    {
      command: `npm run dev -- --port ${WEB_PORT} --strictPort --bypass-lock`,
      cwd: path.join(root, 'apps/web'),
      url: `http://localhost:${WEB_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { VITE_API_URL: `http://localhost:${API_PORT}` },
    },
  ],
})
