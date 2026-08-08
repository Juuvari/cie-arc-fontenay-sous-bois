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
    // The RLS suite's files all hit the same local Postgres and several
    // (events.test.ts, sessions.test.ts) wipe shared tables in their own
    // beforeAll. Vitest's default file parallelism runs files in separate
    // workers against that one database, so two suites' wipes and seeds can
    // interleave — a cross-file race, not a flaky test. Same class of bug as
    // playwright.config.ts's `workers: 1` (see commit 6f62c45) forcing the
    // whole run serial rather than trying to scope teardown per file. Do not
    // re-parallelise this for speed; the database is the shared resource.
    fileParallelism: false,
  },
})
