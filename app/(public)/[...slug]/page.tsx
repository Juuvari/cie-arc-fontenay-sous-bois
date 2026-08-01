import { notFound } from 'next/navigation'
import { MDXRemote } from 'next-mdx-remote/rsc'
import { getContentPage, listContentPages } from '@/lib/content'
import { SectionSubNav } from '@/components/layout/SectionSubNav'

export async function generateStaticParams() {
  const pages = await listContentPages()
  return pages
    .filter((page) => page.slug.length > 0)
    .map((page) => ({ slug: page.slug }))
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string[] }>
}) {
  const { slug } = await params
  const page = await getContentPage(slug)
  if (!page) return {}

  return {
    title: page.frontmatter.title,
    description: page.frontmatter.description,
  }
}

export default async function ContentPageRoute({
  params,
}: {
  params: Promise<{ slug: string[] }>
}) {
  const { slug } = await params
  const page = await getContentPage(slug)

  if (!page) notFound()

  return (
    <>
      <SectionSubNav slug={slug} />
      <article className="prose-club">
        <h1 className="mb-8 text-4xl">{page.frontmatter.title}</h1>
        <MDXRemote source={page.body} />
      </article>
    </>
  )
}
