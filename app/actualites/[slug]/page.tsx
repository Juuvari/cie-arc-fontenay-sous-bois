import Image from 'next/image'
import { notFound } from 'next/navigation'
import { getPublishedPost } from '@/lib/posts'
import { renderTipTap } from '@/lib/tiptap/render'
import { mediaUrl } from '@/components/news/NewsCard'

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const post = await getPublishedPost(slug)
  if (!post) return {}
  return { title: post.title, description: post.excerpt }
}

export default async function PostPage({
  params,
}: {
  params: Promise<{ slug: string }>
}) {
  const { slug } = await params
  const post = await getPublishedPost(slug)

  // A draft and a nonexistent post are indistinguishable here: RLS returns
  // null for both, so both produce the same 404.
  if (!post) notFound()

  const date = new Date(post.publishedAt).toLocaleDateString('fr-FR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

  return (
    <article className="prose-club mx-auto max-w-3xl">
      <p className="label-caps mb-3 text-foret">
        <time dateTime={post.publishedAt}>{date}</time>
        {post.authorName && <> · {post.authorName}</>}
      </p>
      <h1 className="mb-6 text-4xl">{post.title}</h1>

      {post.coverImagePath && (
        <Image
          src={mediaUrl(post.coverImagePath)}
          alt=""
          width={1200}
          height={675}
          className="mb-8 w-full rounded-sm object-cover"
          priority
        />
      )}

      {renderTipTap(post.content)}
    </article>
  )
}
