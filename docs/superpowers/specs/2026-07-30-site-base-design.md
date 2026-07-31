# Compagnie d'Arc de Fontenay-sous-Bois — Site Base

**Date:** 2026-07-30
**Status:** Approved, ready for implementation planning
**Sub-project:** base build — first of several (see §13)

---

## 1. Context

The club currently runs a Wix site at `www.ciedarcfontenaysbois.fr`, built around 2017 and showing its age. It carries genuinely valuable content — the club's history, the *chevalerie* tradition, the Charte des Chevaliers d'Arc de France, practical information for prospective archers — presented through a dated template.

The long-term goal is a modern site with a shared competition calendar, carpooling coordination for away competitions, and member accounts. This document specifies **only the base**: the public site and the news system, built so those features can be added on top without rework.

**Language:** the site is French-only. This document is in English; all user-facing strings, routes, and content are French.

## 2. Scope

### In scope

- Public site: homepage, La Compagnie, Tradition et Chevalerie, Pratiquer, Contact
- Blog ("Actualités") with a browser-based editor for semi-technical club members
- Photo gallery organised into albums
- Authentication for the two-to-four people who publish
- Visual identity: modernised, derived from the existing logo and colours

### Explicitly out of scope

Deferred to later sub-projects, each with its own spec:

- Shared competition calendar
- Carpooling
- Member accounts beyond publishing roles
- Migration of legacy blog posts (news starts fresh; migration reconsidered later)
- Competition results tables (`Résultats Tirs traditionnels internes`)
- Newsletter

### Constraints

| Constraint | Value |
|---|---|
| Framework | React — Next.js chosen (developer is new to Next.js; see §12) |
| Budget | €5–20/month available; design targets ~€0 + domain |
| Authors | Developer plus one or two semi-technical members; no git required |
| Domain | New domain initially; existing domain repointed once in production |

## 3. Stack

**Next.js (App Router) on Vercel + Supabase.**

Chosen over a headless CMS (Sanity) and over a static SPA with a git-backed CMS (Decap). The deciding factor is what comes next: carpooling and calendar sign-ups are transactional, account-driven features. Sanity models content well but has no useful representation of "member X claimed a seat in member Y's car", which would mean adding a second system with a second auth model. Decap has no database at all.

The cost of this choice is building a small admin UI rather than using an excellent free one — a few days of work, repaid by keeping one data system, one auth system, and one deployment.

**This trade-off is conditional.** If the calendar and carpooling are abandoned, Sanity becomes the better answer.

No state-management or data-fetching library. Server components fetch their own data; the admin's needs are met by React's built-in state. Four writable entities do not justify Redux or TanStack Query.

## 4. Architecture

Four layers, each with one responsibility:

**Public site** — server-rendered. Client JavaScript limited to the mobile menu and the gallery lightbox. The site must be fast on a phone with a weak signal at an outdoor range.

**Static content** — MDX files under `content/pages/`. Prose that changes once or twice a year: Histoire, Tradition, Charte, Pratiquer, Direction. Edited via pull request.

**Admin** — `/admin`, client-rendered, behind authentication. Post list, editor, media upload, album management. Isolated from the public site.

**Data** — Supabase: Postgres for posts, albums and images; Storage for files; Auth for publisher accounts. Access enforced by row-level security.

**Invariant: the public site only reads; the admin only writes.** They share type definitions and nothing else. This boundary is what keeps the system comprehensible when the calendar and carpooling land on top of it.

## 5. Data model

### `posts`

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | PK |
| `slug` | text | Unique. Generated from title, editable |
| `title` | text | |
| `excerpt` | text | Card summary and meta description |
| `content` | jsonb | TipTap document |
| `cover_image_path` | text | Nullable, Storage path |
| `status` | text | `draft` \| `published` |
| `published_at` | timestamptz | Nullable |
| `author_id` | uuid | FK → `auth.users` |
| `created_at`, `updated_at` | timestamptz | |

**Content is stored as TipTap JSON, not HTML.** The editor document is the source of truth; the server renders HTML at request time. Reopening a post for editing is lossless, and because the stored document is a structured tree rather than markup, there is no path for script injection. Sanitising user-supplied HTML correctly is hard; not accepting HTML avoids the problem.

**Draft state is a column, not a separate table.** Drafts are invisible to the public because the database refuses to return them.

### `gallery_albums`

`id` (uuid, PK) · `slug` (text, unique) · `title` · `description` · `event_date` (date) · `cover_image_id` (uuid, nullable) · `created_at`

Albums map to real events — a competition, the Bouquet provincial, the fête de la Saint-Sébastien — which is how the club already thinks about its photos.

### `gallery_images`

`id` (uuid, PK) · `album_id` (FK, cascade delete) · `storage_path` · `alt_text` · `width` (int) · `height` (int) · `position` (int)

Deliberately minimal, with two justified exceptions: `alt_text` so the site works with a screen reader, and `width`/`height` so pages can reserve space before images load, preventing layout shift.

### `profiles`

`id` (FK → `auth.users`, PK) · `display_name` · `role` (`member` \| `author` \| `admin`, default `member`) · `created_at`

Needed to sign posts with a human name and to separate "can publish" from "can manage accounts".

**The `member` role arrived earlier than planned, for security reasons.** It was originally scheduled to appear with carpooling. During implementation, review found that a `role` defaulting to `author` combined with Supabase's signup endpoint being enabled meant anyone holding the public anon key could register themselves and become a publisher — reading every draft and gaining write access to posts, gallery, and storage. The absence of a signup page in the application is not a control, because the auth endpoint is reachable directly with no application code involved.

Two independent defences are therefore in place, and both are required:

1. Signup is disabled in Supabase Auth configuration. This must also be set on the hosted project — `config.toml` binds only the local stack.
2. `role` defaults to `member`, and the `handle_new_user` trigger inserts it explicitly, so account creation fails closed. `is_publisher()` accepts only `author` and `admin`. If signup is ever re-enabled, a new account still cannot publish.

Additionally, `authenticated` holds a **column-scoped** `UPDATE` grant on `display_name` only. Postgres enforces column privileges independently of row-level security, so a member cannot promote itself by writing to `role`.

### Row-level security

| Table | Anonymous | Authenticated (`author`/`admin`) |
|---|---|---|
| `posts` | SELECT where `status = 'published'` AND `published_at <= now()` | Full |
| `gallery_albums` | SELECT all | Full |
| `gallery_images` | SELECT all | Full |
| `profiles` | SELECT `display_name` only | Update own; `admin` manages all |

These are database policies, enforced regardless of what application code does.

### Storage

One bucket, `media`, public for reading. Paths namespaced: `posts/<post-id>/<filename>`, `gallery/<album-id>/<filename>`.

**Images are downscaled in the browser before upload** — capped at 2000px on the long edge and re-encoded to WebP. A phone photo is 4–5 MB; the free tier provides 1 GB. Post-downscale, images run 300–400 KB, giving roughly 2,500 photos of headroom. Revisit when storage passes 70%.

## 6. Routes

### Public

| Route | Source |
|---|---|
| `/` | Composed homepage |
| `/[...slug]` | MDX under `content/pages/` |
| `/actualites` | Post list, paginated |
| `/actualites/[slug]` | Single post |
| `/galerie` | Album index |
| `/galerie/[slug]` | Album with lightbox |
| `/contacts` | Contact details, hours, map, form |

The catch-all is the mechanism that matters: `content/pages/pratiquer/ecole-de-tir.mdx` becomes `/pratiquer/ecole-de-tir` with no route file and no registry. Adding a page is adding a file. Title and description come from frontmatter. The navigation menu is an explicit config file, not inferred.

**URL continuity.** Existing slugs are preserved where sensible (`/pratiquer`, `/tradition-et-chevalerie`, `/contacts`) so that repointing the old domain keeps search ranking and bookmarks intact. Two changes, both with permanent redirects from the old paths:

- `/blog-1` → `/actualites` (the `-1` is a Wix artefact)
- `/galerie-photos` → `/galerie`

### Homepage composition

Hero (logo, one-line statement, primary CTA) · short introduction · three most recent actualités · disciplines block (FITA, Salle, Beursault, Fédéral 2×50, Loisir) · practical information (where, when, who to contact) · "nous rejoindre" call to action · FFTA affiliation and partner badges in the footer, including affiliation n° 08 94 260 and déclaration DDJS 09404ET0097.

Omitted: the newsletter signup (requires an email provider and someone willing to write it) and "prochains concours", which belongs to the calendar feature and would otherwise be a placeholder.

### Admin

`/admin` (redirects to post list) · `/admin/articles` · `/admin/articles/nouveau` · `/admin/articles/[id]` · `/admin/galerie` · `/admin/galerie/[id]` · `/admin/compte`

All of `/admin` sits behind middleware that verifies the session before rendering.

### Authentication

Supabase Auth, email and password, cookie-based sessions so server components can read them. **No public signup route** — accounts are created by an admin. A registration page would be surface area with no purpose.

### Contact form

A real form, not a `mailto:` link — "how do I join?" is the most valuable message the site can receive, and `mailto:` loses people on mobile. Submits to a server action, sends via a transactional email provider on its free tier, protected by a honeypot field and a per-IP rate limit. The club's postal address and phone number remain visible on the page as a fallback.

## 7. Design system

Direction: **Tradition modernisée**, premium treatment. Derived from the club's existing green, with the harsh anise replaced by brass. Serif headlines, generous letter-spacing on small text, hairline rules, outlined buttons.

### Palette

| Token | Value | Use |
|---|---|---|
| `--nuit` | `#14251B` | Hero overlays, deepest ground |
| `--foret` | `#1F3D2B` | Headings, primary surfaces |
| `--sauge` | `#3E6B4A` | Secondary surfaces |
| `--laiton` | `#A97E44` | Accent, borders, links |
| `--laiton-clair` | `#D9B676` | Accent on dark ground |
| `--parchemin` | `#F5F1E6` | Page background |
| `--parchemin-2` | `#EDE7D6` | Alternating sections |

Body text on parchment uses `#3d4249`; secondary text `#5a6159`. All combinations must meet WCAG AA (4.5:1 for body, 3:1 for large text) — verify during implementation, particularly brass on parchment, which is the pairing most likely to fail.

**Measured during implementation (Task 2):** the originally specified brass `#B8894A` reached only 2.77:1 on parchment, below the 3:1 floor for large text and non-text contrast. It was darkened to `#A97E44`, measured at 3.23:1. That clears large text, borders, and rules — but **not** the 4.5:1 required for small text. Brass therefore may not be used as a text colour at label sizes; small-caps labels use `--foret` on light grounds. Light brass `--laiton-clair` on dark grounds is unaffected and remains the accent for hero and footer text.

### Typography

Serif for headings, sans-serif for body and UI. Baseline is a Georgia-class serif and the system sans stack; both may be swapped for self-hosted faces via `next/font/local`. **Self-hosted only — no external font requests**, for privacy and to avoid render-blocking.

Rules that carry the "premium" quality, and matter more than the specific typeface:

- Small caps and labels: `letter-spacing` between `0.17em` and `0.34em`, uppercase, sans-serif
- Headings: serif, `font-weight: 400`, `line-height: 1.1`
- Emphasis within headings: italic serif in `--laiton-clair`
- Separators: 1px rules, never coloured blocks
- Buttons: outlined, filling on hover; one primary and one ghost secondary per view

### Components

Header with logo and horizontal nav · hero with photographic background and gradient veil · section heading (kicker + serif h2 + 54px rule) · news card (thumbnail, date in small caps, serif title, excerpt, "lire la suite") · button set (outline, solid, ghost) · gallery grid with lightbox · footer with affiliations.

### Note on photography

The design is handsome but reads slightly austere for a *club associatif*. The remedy is photographic, not typographic: pictures of members rather than of equipment. This is a content commitment for the club, recorded here so it is not mistaken for a design problem.

## 8. Content structure

```
content/pages/
  la-compagnie/index.mdx          → /la-compagnie
  la-compagnie/histoire.mdx       → /la-compagnie/histoire
  la-compagnie/direction.mdx      → /la-compagnie/direction
  tradition-et-chevalerie/index.mdx
  tradition-et-chevalerie/charte.mdx
  pratiquer/index.mdx
  pratiquer/entrainement.mdx
  pratiquer/ecole-de-tir.mdx
  pratiquer/inscription.mdx
```

Frontmatter: `title`, `description`, `order` (for nav), optional `heroImage`.

Prose is carried over from the existing site. Club paperwork (licence forms, règlement intérieur, FFTA documents) lives in `public/documents/` and is linked from the relevant pages.

## 9. Error handling

**Unknown URL** — a styled French 404 with a link home. A draft post is indistinguishable from a nonexistent one to a logged-out visitor: identical 404, no hint that anything is hidden.

**Image upload** is the failure most likely to occur in practice, because it happens on club wifi from a phone. Per-file progress; successful uploads in a batch are kept when one fails; failed files can be retried individually. Losing nine uploads because the tenth timed out is the specific behaviour to design against.

**Contact form** reports plainly whether the message was sent. If the email provider is down, it says so and surfaces the club's address rather than silently discarding the message.

**Supabase unreachable** — static pages still render, since MDX is built at deploy time with no database in the path. The site degrades to "les actualités sont temporairement indisponibles" rather than going dark. This is a direct benefit of keeping prose in the repository.

## 10. Testing

**Unit (Vitest)** — slug generation and collision handling, frontmatter parsing, TipTap JSON → HTML rendering, image downscaling calculations.

**End-to-end (Playwright)** — four flows that must not break:

1. Publishing a post makes it publicly visible
2. A draft is unreachable by an anonymous visitor
3. Image upload attaches to a post and appears on the public page
4. `/admin` is unreachable when logged out

**Database policy tests** — connect as an anonymous user and assert that reading drafts fails and that all writes fail. The UI hiding a button is not a security control; these tests verify the control that actually exists. This suite is required, not optional.

**Not tested:** page layouts, MDX prose, visual appearance. These change for good reasons; snapshot tests on them produce noise rather than confidence.

**CI:** GitHub Actions running lint, typecheck, unit and e2e on every push.

## 11. Deployment and cost

| Item | Service | Cost |
|---|---|---|
| Hosting | Vercel Hobby | €0 |
| Database, auth, storage | Supabase free tier (500 MB DB, 1 GB storage) | €0 |
| Transactional email | Free tier | €0 |
| Domain | Registrar | ~€12/year |

Well inside the stated budget, with headroom to upgrade if traffic or storage ever justify it.

Preview deployments per pull request. Production deploys from `main`. The old domain is repointed only once the new site is validated in production.

## 12. Implementation note

The developer is experienced with React but new to Next.js. The implementation plan must explain the server/client component boundary where it occurs rather than presenting code without rationale. The design deliberately keeps that boundary in a small number of obvious places: the public site is server-rendered throughout, and `"use client"` appears essentially only in the admin, the mobile menu, and the gallery lightbox. Nothing in this design requires advanced Next.js features.

## 13. Deferred

Recorded so the base does not accidentally preclude them:

- **Competition calendar** — new tables, new routes. The homepage reserves a place for "prochains concours".
- **Carpooling** — rides, seats, claims. Relational by nature; `profiles` gains a `member` role.
- **Member accounts** — Supabase Auth already present; requires a signup flow and role expansion.
- **Legacy blog migration** — decide once the new blog is in use.
- **Competition results** — structured data, deserves its own model.

## 14. Open questions

None blocking. Two decisions deferred to implementation:

1. **Specific typefaces.** The baseline is a Georgia-class serif and the system sans stack. Swapping in self-hosted faces is a contained change; the letter-spacing and weight rules in §7 matter more than the choice itself.
2. **Transactional email provider.** Any provider with a free tier adequate for a club's contact volume. Selection deferred to implementation.
