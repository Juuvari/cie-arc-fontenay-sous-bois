import { defineConfig } from '@playwright/test'
import { loadEnv } from 'vite'

// Same rationale as vitest.config.ts: load .env.local for a clean local
// shell, but let an explicit environment variable (as CI supplies) win.
const fileEnv = loadEnv('', process.cwd(), '')
for (const [key, value] of Object.entries(fileEnv)) {
  if (process.env[key] === undefined) process.env[key] = value
}

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  use: { baseURL: 'http://localhost:3000' },
  webServer: {
    command: 'npm run build && npm run start',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
})
