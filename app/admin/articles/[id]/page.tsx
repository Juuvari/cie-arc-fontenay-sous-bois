import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { PostEditor } from '@/components/admin/PostEditor'
import type { TipTapDoc } from '@/lib/tiptap/render'

export const metadata = { title: 'Modifier un article' }

export default async function EditPostPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  const { data: post } = await supabase
    .from('posts')
    .select('id, slug, title, excerpt, content, status, cover_image_path')
    .eq('id', id)
    .maybeSingle()

  if (!post) notFound()

  return (
    <>
      <h1 className="mb-8 text-3xl">Modifier l&apos;article</h1>
      <PostEditor
        initial={{
          id: post.id,
          slug: post.slug,
          title: post.title,
          excerpt: post.excerpt,
          content: post.content as unknown as TipTapDoc,
          status: post.status as 'draft' | 'published',
          coverImagePath: post.cover_image_path,
        }}
      />
    </>
  )
}
