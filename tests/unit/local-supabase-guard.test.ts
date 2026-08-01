import { describe, it, expect, afterEach } from 'vitest'
import { assertLocalSupabase as assertLocalSupabaseRls } from '@/tests/rls/helpers'
import { assertLocalSupabase as assertLocalSupabaseE2e } from '@/tests/e2e/fixtures'

// This guard is the only thing standing between `npm test` and silently
// deleting every published article (or real auth users) if production
// credentials ever land in .env.local. It must not be quietly removable —
// these tests fail loudly if either copy of the guard stops throwing.
describe('assertLocalSupabase', () => {
  const originalUrl = process.env.NEXT_PUBLIC_SUPABASE_URL

  afterEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = originalUrl
  })

  it.each([
    ['tests/rls/helpers', assertLocalSupabaseRls],
    ['tests/e2e/fixtures', assertLocalSupabaseE2e],
  ])('%s throws for a non-local Supabase URL', (_name, assertLocalSupabase) => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'https://production-project.supabase.co'
    expect(() => assertLocalSupabase()).toThrow(/non-local Supabase/)
  })

  it.each([
    ['tests/rls/helpers', assertLocalSupabaseRls],
    ['tests/e2e/fixtures', assertLocalSupabaseE2e],
  ])('%s allows a local Supabase URL', (_name, assertLocalSupabase) => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://127.0.0.1:54321'
    expect(() => assertLocalSupabase()).not.toThrow()
  })
})
