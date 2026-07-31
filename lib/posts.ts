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
): Promise<{ posts: PostSummary[]; total: number }> {
  const supabase = await createServerClient()
  const from = (page - 1) * perPage

  const { data, count } = await supabase
    .from('posts')
    .select(LIST_COLUMNS, { count: 'exact' })
    .order('published_at', { ascending: false })
    .range(from, from + perPage - 1)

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
  }
}

export async function getPublishedPost(slug: string): Promise<PostDetail | null> {
  const supabase = await createServerClient()

  const { data } = await supabase
    .from('posts')
    .select(`${LIST_COLUMNS}, content, profiles(display_name)`)
    .eq('slug', slug)
    .maybeSingle()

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
}
