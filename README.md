# Compagnie d'Arc de Fontenay-sous-Bois

Public website and news/gallery CMS for the Compagnie d'Arc de Fontenay-sous-Bois,
a real archery club. Next.js App Router + TypeScript + Tailwind v4, backed by
Supabase (Postgres, auth, storage) running locally via the Supabase CLI.

No webfonts: type is system/serif stacks, deliberately — do not add
`next/font` or any Google Fonts import.

## Prerequisites

- Node 20+
- Docker (required by the local Supabase stack)
- The Supabase CLI (installed as a dev dependency; invoke it with `npx supabase`
  or the `types:db` script below)

## First-time setup

```bash
npm install
cp .env.example .env.local   # fill in the values described below
npx supabase start           # boots local Postgres, auth, storage, Studio
npm run dev
```

`supabase start` prints the local `anon` and `service_role` keys and the API
URL — copy them into `.env.local`. Studio (the local Supabase admin UI) is
served on the port printed alongside them, normally
[http://127.0.0.1:54323](http://127.0.0.1:54323).

Leave the stack running across sessions — do not run `supabase stop` unless
you intend to. Do not edit `supabase/config.toml` casually; it controls the
local stack's ports and services.

## npm scripts

| Script | What it does |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build |
| `npm run start` | Serve a production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm test` | Unit tests + RLS policy tests (Vitest) |
| `npm run test:watch` | Unit/RLS tests in watch mode |
| `npm run test:e2e` | Playwright end-to-end tests (needs the dev server and local Supabase running) |
| `npm run types:db` | Regenerate `lib/supabase/types.ts` from the local database schema |

`npm test` and `npm run test:e2e` talk to the **local** Supabase instance
using the service role key, and some tests delete/recreate rows and auth
users as part of seeding. A guard in `tests/rls/helpers.ts` and
`tests/e2e/fixtures.ts` refuses to run against any `NEXT_PUBLIC_SUPABASE_URL`
that isn't `127.0.0.1`/`localhost` — never point `.env.local` at a production
project and run these.

## Where content lives

- **Static pages** (`/la-compagnie`, `/tradition-et-chevalerie`,
  `/pratiquer`, and their sub-pages) are MDX files under `content/pages/`.
  A file's path becomes its URL: `content/pages/pratiquer/ecole-de-tir.mdx`
  → `/pratiquer/ecole-de-tir`, and `index.mdx` in a folder becomes that
  folder's own page. Each file needs frontmatter (`title`, `description`,
  optionally `order` and `heroImage`) — see `lib/content.ts` and the
  existing files under `content/pages/` for the shape.
- **News articles** and **gallery albums/images** live in the database
  (`posts`, `gallery_albums`, `gallery_images` — see
  `supabase/migrations/0001_initial_schema.sql`) and are authored through
  `/admin` by a signed-in publisher, not by editing files.

To add a new static page: create the `.mdx` file under `content/pages/`
with frontmatter, and add a nav entry in `lib/nav.ts` if it should appear in
the header/footer navigation.

## Environment variables

See `.env.example`. All are required for the app to run correctly:

- `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — from
  `supabase start` for local dev.
- `SUPABASE_SERVICE_ROLE_KEY` — same source. Server-only; never expose it to
  the browser. Used to bypass RLS for test seeding and the rate limiter.
- `RESEND_API_KEY`, `CONTACT_RECIPIENT`, `CONTACT_SENDER` — the contact
  form's email delivery (see `lib/email.ts`). `CONTACT_SENDER` must be a
  domain Resend has verified for the account in use.
- `RATE_LIMIT_SALT` — salts the hashed IP stored by the contact form's rate
  limiter. Required; there is no fallback, because a hardcoded default salt
  would make the stored hashes trivially reversible. Generate a random value
  per environment, e.g. `openssl rand -hex 32`.
- `NEXT_PUBLIC_SITE_URL` — the canonical origin used to build absolute URLs
  in `app/sitemap.ts` and `app/robots.ts`.

## Running migrations

Migrations live in `supabase/migrations/` and apply automatically when you
run `npx supabase start` (or `npx supabase db reset` to reapply from
scratch against the local database). Add new migrations with
`npx supabase migration new <name>`, then run `npm run types:db` to refresh
the generated TypeScript types.

## Creating a publisher account

There is no sign-up form and no admin UI to promote a user — this is a
deliberate, manual step.

1. Create the account by signing in once at `/admin/login` (or via Studio →
   Authentication) with the person's email. `handle_new_user()`
   (`supabase/migrations/0001_initial_schema.sql`) fires automatically and
   creates their `profiles` row with `role = 'member'` — **always**, with no
   exception. A `member` can sign in but every write is refused by RLS
   (`is_publisher()` in `supabase/migrations/0002_rls_policies.sql` requires
   `role` to be `'author'` or `'admin'`), and `app/admin/layout.tsx` blocks
   them from the admin shell entirely.
2. Promote them by updating their `profiles.role` directly — via Studio's
   table editor, or:
   ```sql
   update public.profiles set role = 'author' where id = '<their auth user id>';
   ```
   Use `'admin'` instead of `'author'` only if they also need whatever
   admin-only capability exists beyond publishing (currently none — the two
   roles behave identically at the RLS layer for posts/gallery).

Without this step, a new account can sign in but cannot publish anything,
and the admin shell will show "Accès réservé".
