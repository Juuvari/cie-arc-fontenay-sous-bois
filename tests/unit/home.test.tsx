import { describe, it, expect, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'

// The homepage's own news section has three distinct states (posts,
// genuinely empty, unavailable). Task 6's outage was fixed at the
// lib/posts.ts level and /actualites already renders all three states
// correctly — this test exists so the homepage's *own* conditional wiring
// (app/(public)/page.tsx) is covered directly, not just inferred from
// those other two call sites. Swapping the `unavailable` and
// `posts.length === 0` branches in page.tsx must fail this test.
const listPublishedPosts = vi.fn()

vi.mock('@/lib/posts', () => ({ listPublishedPosts }))
// UpcomingEvents is its own async server component rendered inside Home.
// react-dom/server's renderToStaticMarkup — a synchronous, non-Flight
// renderer — cannot render an async component nested in JSX at all (it
// suspends with "A component suspended while responding to synchronous
// input" regardless of how fast its data call resolves); only Next's actual
// RSC runtime supports that. This file's own subject is Home's Actualités
// wiring, so the fix is to stub UpcomingEvents out as an ordinary sync
// component rather than pull in Flight-rendering machinery for an unrelated
// section.
vi.mock('@/components/home/UpcomingEvents', () => ({ UpcomingEvents: () => null }))

const { default: Home } = await import('@/app/(public)/page')

async function renderHome() {
  const element = await Home()
  return renderToStaticMarkup(element)
}

describe('Home', () => {
  it('shows the unavailable message when the database is unreachable', async () => {
    listPublishedPosts.mockResolvedValueOnce({ posts: [], total: 0, unavailable: true })

    const html = await renderHome()

    expect(html).toContain('Les actualités sont temporairement indisponibles.')
    expect(html).not.toContain('Aucune actualité pour le moment.')
  })

  it('shows the empty message when the database is reachable but has no posts', async () => {
    listPublishedPosts.mockResolvedValueOnce({ posts: [], total: 0, unavailable: false })

    const html = await renderHome()

    expect(html).toContain('Aucune actualité pour le moment.')
    expect(html).not.toContain('Les actualités sont temporairement indisponibles.')
  })

  it('shows the news grid and the "toutes les actualités" link when posts are present', async () => {
    listPublishedPosts.mockResolvedValueOnce({
      posts: [
        {
          id: '1',
          slug: 'premier-article',
          title: 'Premier article',
          excerpt: 'Résumé.',
          coverImagePath: null,
          publishedAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      total: 1,
      unavailable: false,
    })

    const html = await renderHome()

    expect(html).toContain('Premier article')
    expect(html).toContain('Toutes les actualités')
    expect(html).not.toContain('Aucune actualité pour le moment.')
    expect(html).not.toContain('Les actualités sont temporairement indisponibles.')
  })
})
