import Link from 'next/link'
import { Hero } from '@/components/home/Hero'
import { UpcomingEvents } from '@/components/home/UpcomingEvents'
import { DisciplinesGrid } from '@/components/home/DisciplinesGrid'
import { PraticalInfo } from '@/components/home/PraticalInfo'
import { NewsCard } from '@/components/news/NewsCard'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { listPublishedPosts } from '@/lib/posts'

export default async function Home() {
  const { posts, unavailable } = await listPublishedPosts(1, 3)

  return (
    <>
      <Hero />

      <section className="mb-20">
        <SectionHeading kicker="Vie de la compagnie" title="Actualités" />

        {unavailable ? (
          <p className="text-secondaire">
            Les actualités sont temporairement indisponibles.
          </p>
        ) : posts.length === 0 ? (
          <p className="text-secondaire">Aucune actualité pour le moment.</p>
        ) : (
          <>
            <div className="grid gap-6 md:grid-cols-3">
              {posts.map((post) => (
                <NewsCard key={post.id} post={post} />
              ))}
            </div>
            <Link
              href="/actualites"
              className="label-caps mt-6 inline-block text-foret transition-colors hover:text-sauge"
            >
              Toutes les actualités →
            </Link>
          </>
        )}
      </section>

      <UpcomingEvents />

      <DisciplinesGrid />
      <PraticalInfo />
    </>
  )
}
