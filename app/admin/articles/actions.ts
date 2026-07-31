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
    const { error } = await supabase
      .from('posts')
      .update({
        title,
        excerpt,
        content: content as Json,
        status,
        cover_image_path: coverImagePath,
        published_at: status === 'published' ? new Date().toISOString() : null,
      })
      .eq('id', id)

    if (error) return { error: "L'enregistrement a échoué." }
  } else {
    const { data: existing } = await supabase.from('posts').select('slug')
    const slug = uniqueSlug(title, (existing ?? []).map((row) => row.slug))

    const { error } = await supabase.from('posts').insert({
      slug,
      title,
      excerpt,
      content: content as Json,
      status,
      cover_image_path: coverImagePath,
      author_id: user.id,
      published_at: status === 'published' ? new Date().toISOString() : null,
    })

    if (error) return { error: "L'enregistrement a échoué." }
  }

  revalidatePath('/actualites')
  revalidatePath('/admin/articles')
  revalidatePath('/')
}

export async function deletePost(id: string) {
  const supabase = await createServerClient()
  const { error } = await supabase.from('posts').delete().eq('id', id)

  // No UI calls this yet (that lands with the article list actions in a
  // later task), so there is nowhere to surface a French error message.
  // A refused/failed delete must not look identical to a successful one,
  // though: throw instead of silently redirecting as if it worked, so a
  // failure is at least visible via the nearest error boundary rather than
  // revalidating paths for a delete that never happened.
  if (error) throw new Error("La suppression a échoué.")

  revalidatePath('/actualites')
  revalidatePath('/admin/articles')
  redirect('/admin/articles')
}
