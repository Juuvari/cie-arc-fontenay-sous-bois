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
  // `fullyParallel: false` serialises tests *within* a file but still runs
  // files concurrently across workers. One worker makes the whole run
  // serial, and it is deliberate rather than cautious:
  //
  // `password-reset.spec.ts`'s "a member can complete a reset and sign in
  // with the new password" fails intermittently under concurrency, landing
  // on /connexion?erreur=lien with error_code=otp_expired — the recovery
  // token in the delivered mail is rejected when it is followed. It passes
  // when that file runs alone, and the whole suite passes at --workers=1.
  //
  // The root cause is NOT established. Three hypotheses were tested against
  // the running stack and all three were disproved: the auth email budget
  // (auth.rate_limit.email_sent, raised to 200 — still failed), the shared
  // reset address in that spec (given its own address, requested once —
  // still failed), and the verification/sign-in rate limits
  // (token_verifications and sign_in_sign_ups raised to 3000 — still
  // failed). Something in a concurrently running spec invalidates the
  // recovery token; what, exactly, is unknown.
  //
  // Cycle 3 did not introduce the bug — it added roughly twenty tests, and
  // the extra concurrency made a latent flake reproducible. Before this the
  // suite was 64 tests and green. The cost of one worker is about 25
  // seconds on a ~1.1 minute run; the cost of leaving it is a red suite
  // that teaches people to re-run until it goes green.
  workers: 1,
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
