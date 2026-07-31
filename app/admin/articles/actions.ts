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
  await supabase.from('posts').delete().eq('id', id)

  revalidatePath('/actualites')
  revalidatePath('/admin/articles')
  redirect('/admin/articles')
}
