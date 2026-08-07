import Link from 'next/link'
import { listPublishedPosts } from '@/lib/posts'
import { NewsCard } from '@/components/news/NewsCard'
import { SectionHeading } from '@/components/ui/SectionHeading'

export const metadata = { title: 'Actualités' }

const PER_PAGE = 9

export default async function ActualitesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>
}) {
  const { page } = await searchParams
  const current = Math.max(1, Math.floor(Number(page ?? '1')) || 1)
  const { posts, total, unavailable } = await listPublishedPosts(current, PER_PAGE)
  const pageCount = Math.max(1, Math.ceil(total / PER_PAGE))

  return (
    <>
      <SectionHeading kicker="Vie de la compagnie" title="Actualités" level={1} />

      {unavailable ? (
        <p className="text-secondaire">
          Les actualités sont temporairement indisponibles.
        </p>
      ) : posts.length === 0 ? (
        <p className="text-secondaire">Aucune actualité pour le moment.</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-3">
          {posts.map((post) => (
            <NewsCard key={post.id} post={post} />
          ))}
        </div>
      )}

      {pageCount > 1 && (
        <nav aria-label="Pagination" className="mt-10 flex gap-4">
          {current > 1 && (
            <Link href={`/actualites?page=${current - 1}`} className="label-caps text-foret">
              ← Page précédente
            </Link>
          )}
          {current < pageCount && (
            <Link href={`/actualites?page=${current + 1}`} className="label-caps text-foret">
              Page suivante →
            </Link>
          )}
        </nav>
      )}
    </>
  )
}
