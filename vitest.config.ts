import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

// Local dev has no shell env vars, so tests (RLS in particular) need
// .env.local. CI sets these explicitly in the workflow, so an explicit
// environment variable must win over whatever the file says — only fill in
// values that aren't already set.
const fileEnv = loadEnv('', process.cwd(), '')
for (const [key, value] of Object.entries(fileEnv)) {
  if (process.env[key] === undefined) process.env[key] = value
}

export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.{ts,tsx}', 'tests/rls/**/*.test.ts'],
  },
})
