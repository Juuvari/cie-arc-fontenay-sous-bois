import Link from 'next/link'
import Image from 'next/image'
import type { PostSummary } from '@/lib/posts'

const MEDIA_BASE = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/media`

export function mediaUrl(path: string): string {
  return `${MEDIA_BASE}/${path}`
}

export function NewsCard({ post }: { post: PostSummary }) {
  const date = new Date(post.publishedAt).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <article className="overflow-hidden rounded-sm border border-foret/10 bg-white">
      {post.coverImagePath && (
        <Image
          src={mediaUrl(post.coverImagePath)}
          alt=""
          width={600}
          height={400}
          className="h-32 w-full object-cover"
        />
      )}
      <div className="p-5">
        <p className="label-caps mb-2 text-foret">
          <time dateTime={post.publishedAt}>{date}</time>
        </p>
        <h3 className="mb-2 text-lg">
          <Link href={`/actualites/${post.slug}`} className="hover:text-sauge">
            {post.title}
          </Link>
        </h3>
        <p className="text-sm leading-relaxed text-secondaire">{post.excerpt}</p>
      </div>
    </article>
  )
}
