import type { MetadataRoute } from 'next'
import { listContentPages } from '@/lib/content'
import { listPublishedPosts } from '@/lib/posts'
import { listAlbums } from '@/lib/albums'

const BASE = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://www.ciedarcfontenaysbois.fr'

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [pages, { posts }, albums] = await Promise.all([
    listContentPages(),
    listPublishedPosts(1, 1000),
    listAlbums(),
  ])

  return [
    { url: BASE, priority: 1 },
    { url: `${BASE}/actualites`, priority: 0.8 },
    { url: `${BASE}/galerie`, priority: 0.6 },
    { url: `${BASE}/contacts`, priority: 0.6 },
    ...pages.map((page) => ({ url: `${BASE}/${page.slug.join('/')}` })),
    ...posts.map((post) => ({
      url: `${BASE}/actualites/${post.slug}`,
      lastModified: new Date(post.publishedAt),
    })),
    ...albums.map((album) => ({ url: `${BASE}/galerie/${album.slug}` })),
  ]
}
