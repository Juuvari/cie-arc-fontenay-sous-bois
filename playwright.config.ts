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
    // Opt-in for next.config.ts's local-Supabase image allowance (see the
    // comment there). Set only here, for this build, never in a production
    // deploy — the upload e2e test needs next/image to fetch cover images
    // from the local Supabase storage bucket.
    env: { ...process.env, ALLOW_LOCAL_IMAGES: '1' },
  },
})
