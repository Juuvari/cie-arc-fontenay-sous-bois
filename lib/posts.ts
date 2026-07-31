import { cache } from 'react'
import { createServerClient } from '@/lib/supabase/server'
import type { TipTapDoc } from '@/lib/tiptap/render'

export type PostSummary = {
  id: string
  slug: string
  title: string
  excerpt: string
  coverImagePath: string | null
  publishedAt: string
}

export type PostDetail = PostSummary & {
  content: TipTapDoc
  authorName: string | null
}

const LIST_COLUMNS = 'id, slug, title, excerpt, cover_image_path, published_at'

export async function listPublishedPosts(
  page = 1,
  perPage = 9,
): Promise<{ posts: PostSummary[]; total: number; unavailable: boolean }> {
  const supabase = await createServerClient()
  const from = (page - 1) * perPage

  const { data, count, error } = await supabase
    .from('posts')
    .select(LIST_COLUMNS, { count: 'exact' })
    .order('published_at', { ascending: false })
    .range(from, from + perPage - 1)

  if (error) {
    // Per spec §9, a database outage must not take the page down — static
    // pages (and this one, gracefully) keep rendering. Log server-side and
    // hand the caller an explicit "unavailable" flag it can render
    // distinctly from a genuinely empty result, instead of throwing.
    console.error('listPublishedPosts: query failed', error)
    return { posts: [], total: 0, unavailable: true }
  }

  return {
    posts: (data ?? []).map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      coverImagePath: row.cover_image_path,
      publishedAt: row.published_at!,
    })),
    total: count ?? 0,
    unavailable: false,
  }
}

// Wrapped in React's cache() so generateMetadata and the page component —
// which both call this with the same slug during one request — share a
// single database round trip instead of each hitting Supabase separately
// (Supabase client calls aren't deduplicated by Next's fetch cache the way
// plain fetch() is).
export const getPublishedPost = cache(
  async (slug: string): Promise<PostDetail | null> => {
    const supabase = await createServerClient()

    const { data, error } = await supabase
      .from('posts')
      .select(`${LIST_COLUMNS}, content, profiles(display_name)`)
      .eq('slug', slug)
      .maybeSingle()

    if (error) {
      // Distinct from "no such post": a query failure must not be silently
      // treated as not-found, which would 404 a database outage instead of
      // surfacing it.
      console.error(`getPublishedPost: query failed for slug "${slug}"`, error)
      throw new Error('Impossible de charger cet article.')
    }

    if (!data) return null

    const profile = data.profiles as { display_name: string } | null

    return {
      id: data.id,
      slug: data.slug,
      title: data.title,
      excerpt: data.excerpt,
      coverImagePath: data.cover_image_path,
      publishedAt: data.published_at!,
      content: data.content as unknown as TipTapDoc,
      authorName: profile?.display_name ?? null,
    }
  },
)
