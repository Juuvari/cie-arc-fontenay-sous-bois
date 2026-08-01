'use server'

import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { uniqueSlug } from '@/lib/admin/posts'
import type { UploadedImage } from '@/components/admin/MediaUploader'

export async function saveAlbum(formData: FormData) {
  const supabase = await createServerClient()

  const id = formData.get('id') ? String(formData.get('id')) : null
  const title = String(formData.get('title') ?? '').trim()
  const description = String(formData.get('description') ?? '').trim()
  const eventDate = String(formData.get('eventDate') ?? '') || null

  if (!title) return { error: 'Le titre est obligatoire.' }

  if (id) {
    const { error } = await supabase
      .from('gallery_albums')
      .update({ title, description, event_date: eventDate })
      .eq('id', id)
    if (error) return { error: "L'enregistrement a échoué." }

    revalidatePath('/galerie')
    revalidatePath(`/admin/galerie/${id}`)
    return { saved: true }
  }

  const { data: existing } = await supabase.from('gallery_albums').select('slug')
  const slug = uniqueSlug(title, (existing ?? []).map((row) => row.slug))

  const { data, error } = await supabase
    .from('gallery_albums')
    .insert({ slug, title, description, event_date: eventDate })
    .select('id')
    .single()

  if (error || !data) return { error: "L'enregistrement a échoué." }

  revalidatePath('/galerie')
  revalidatePath('/admin/galerie')
  redirect(`/admin/galerie/${data.id}`)
}

// `position` is derived from a count query and then used to insert every
// upload in the same batch. Two publishers (or two tabs) adding photos to
// the same album at the same moment could both read the same count and
// write overlapping positions. There is no unique constraint on
// (album_id, position) — see supabase/migrations/0001_initial_schema.sql —
// so a collision cannot fail the insert or lose a row; it can only leave
// two images tied for the same slot, which a stable sort resolves by
// whichever happened to come back first from the select. Given this is a
// single-club admin tool where photos are added by one volunteer at a
// time, tens of images per album, and the worst case is "two photos in
// arguably the wrong relative order" rather than data loss, a proper
// transactional position (e.g. a DB sequence or a serializable retry) is
// not worth the added complexity here.
export type InsertedImage = {
  id: string
  storagePath: string
  altText: string
  width: number
  height: number
}

// Returns the inserted rows (with their real database ids) rather than
// leaving the caller to invent placeholder ids for optimistic UI: a
// placeholder id is not a valid uuid, so any follow-up call scoped by
// `.eq('id', imageId)` — updateImageAlt, deleteImage — would silently
// match nothing until the page reloaded and picked up the real id.
export async function addImages(
  albumId: string,
  uploads: UploadedImage[],
): Promise<{ images: InsertedImage[] } | { error: string }> {
  const supabase = await createServerClient()

  const { count } = await supabase
    .from('gallery_images')
    .select('id', { count: 'exact', head: true })
    .eq('album_id', albumId)

  const { data, error } = await supabase
    .from('gallery_images')
    .insert(
      uploads.map((upload, index) => ({
        album_id: albumId,
        storage_path: upload.path,
        width: upload.width,
        height: upload.height,
        position: (count ?? 0) + index,
      })),
    )
    .select('id, storage_path, alt_text, width, height')

  if (error || !data) return { error: "L'ajout des photos a échoué." }

  revalidatePath('/galerie')
  revalidatePath(`/admin/galerie/${albumId}`)

  return {
    images: data.map((row) => ({
      id: row.id,
      storagePath: row.storage_path,
      altText: row.alt_text,
      width: row.width,
      height: row.height,
    })),
  }
}

export async function updateImageAlt(
  imageId: string,
  altText: string,
): Promise<{ error?: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase
    .from('gallery_images')
    .update({ alt_text: altText })
    .eq('id', imageId)

  if (error) return { error: "L'enregistrement du texte alternatif a échoué." }

  revalidatePath('/galerie')
  return {}
}

// Deleting an image removes only the database row here; the underlying
// object in the `media` storage bucket is left in place rather than being
// removed in the same call. The storage delete is a second network call
// against a different API with its own failure modes (and its own RLS/
// policy surface); doing it best-effort after the row delete would either
// swallow errors silently or need its own French-facing error path for a
// failure the publisher can't act on anyway (the photo is already gone
// from every page that reads it). A future cleanup task (a scheduled job
// that diffs storage objects against gallery_images.storage_path) is the
// right place to reclaim orphaned files without coupling that risk to the
// interactive delete button.
export async function deleteImage(imageId: string): Promise<{ error?: string }> {
  const supabase = await createServerClient()
  const { error } = await supabase.from('gallery_images').delete().eq('id', imageId)

  if (error) return { error: "La suppression a échoué." }

  revalidatePath('/galerie')
  return {}
}
