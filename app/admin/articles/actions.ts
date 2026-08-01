'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { uniqueSlug } from '@/lib/admin/posts'
import type { Json } from '@/lib/supabase/types'

export async function savePost(formData: FormData) {
  const supabase = await createServerClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { error: 'Session expirée. Reconnectez-vous.' }

  const id = formData.get('id') ? String(formData.get('id')) : null
  const title = String(formData.get('title') ?? '').trim()
  const excerpt = String(formData.get('excerpt') ?? '').trim()
  const status = formData.get('status') === 'published' ? 'published' : 'draft'
  const coverImagePath = String(formData.get('coverImagePath') ?? '') || null

  if (!title) return { error: 'Le titre est obligatoire.' }

  let content: unknown
  try {
    content = JSON.parse(String(formData.get('content') ?? '{}'))
  } catch {
    return { error: "Le contenu de l'éditeur est illisible." }
  }

  if (id) {
    // published_at must only move on the draft→published transition. Editing
    // a typo in an already-published post (published→published) must not
    // rewrite its date and jump it to the top of /actualites, the homepage
    // news block, and the sitemap — the record of when it actually went live
    // is preserved. Returning to draft clears it, since a draft has no
    // publication date.
    const { data: current } = await supabase
      .from('posts')
      .select('status, published_at')
      .eq('id', id)
      .maybeSingle()

    let publishedAt: string | null
    if (status !== 'published') {
      publishedAt = null
    } else if (current?.status === 'published' && current.published_at) {
      publishedAt = current.published_at
    } else {
      publishedAt = new Date().toISOString()
    }

    const { error } = await supabase
      .from('posts')
      .update({
        title,
        excerpt,
        content: content as Json,
        status,
        cover_image_path: coverImagePath,
        published_at: publishedAt,
      })
      .eq('id', id)

    if (error) return { error: "L'enregistrement a échoué." }

    revalidatePath('/actualites')
    revalidatePath('/admin/articles')
    revalidatePath('/')
    return
  }

  const { data: existing } = await supabase.from('posts').select('slug')
  const slug = uniqueSlug(title, (existing ?? []).map((row) => row.slug))

  const { data: inserted, error } = await supabase
    .from('posts')
    .insert({
      slug,
      title,
      excerpt,
      content: content as Json,
      status,
      cover_image_path: coverImagePath,
      author_id: user.id,
      published_at: status === 'published' ? new Date().toISOString() : null,
    })
    .select('id')
    .single()

  if (error || !inserted) return { error: "L'enregistrement a échoué." }

  revalidatePath('/actualites')
  revalidatePath('/admin/articles')
  revalidatePath('/')
  redirect(`/admin/articles/${inserted.id}`)
}
