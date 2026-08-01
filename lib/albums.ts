import { createServerClient } from '@/lib/supabase/server'

export type AlbumSummary = {
  id: string
  slug: string
  title: string
  description: string
  eventDate: string | null
  coverPath: string | null
  imageCount: number
}

export type AlbumImage = {
  id: string
  storagePath: string
  altText: string
  width: number
  height: number
}

export async function listAlbums(): Promise<AlbumSummary[]> {
  const supabase = await createServerClient()

  // gallery_albums and gallery_images have two foreign keys between them
  // (gallery_images.album_id, and gallery_albums.cover_image_id), so
  // PostgREST can't infer which relationship to embed from the bare table
  // name alone (PGRST201). Naming the album_id FK explicitly disambiguates.
  const { data } = await supabase
    .from('gallery_albums')
    .select(
      'id, slug, title, description, event_date, gallery_images!gallery_images_album_id_fkey(id, storage_path)',
    )
    .order('event_date', { ascending: false, nullsFirst: false })

  return (data ?? []).map((album) => {
    const images = (album.gallery_images ?? []) as { id: string; storage_path: string }[]

    return {
      id: album.id,
      slug: album.slug,
      title: album.title,
      description: album.description,
      eventDate: album.event_date,
      coverPath: images[0]?.storage_path ?? null,
      imageCount: images.length,
    }
  })
}

// Images are sorted by `position` in application code rather than in the
// query: PostgREST cannot order an embedded relation independently of its
// parent, and an album holds tens of images, not thousands.
export async function getAlbum(
  slug: string,
): Promise<{ album: AlbumSummary; images: AlbumImage[] } | null> {
  const supabase = await createServerClient()

  const { data } = await supabase
    .from('gallery_albums')
    .select(
      'id, slug, title, description, event_date, gallery_images!gallery_images_album_id_fkey(id, storage_path, alt_text, width, height, position)',
    )
    .eq('slug', slug)
    .maybeSingle()

  if (!data) return null

  const images = (
    (data.gallery_images ?? []) as {
      id: string
      storage_path: string
      alt_text: string
      width: number
      height: number
      position: number
    }[]
  )
    .sort((a, b) => a.position - b.position)
    .map((image) => ({
      id: image.id,
      storagePath: image.storage_path,
      altText: image.alt_text,
      width: image.width,
      height: image.height,
    }))

  return {
    album: {
      id: data.id,
      slug: data.slug,
      title: data.title,
      description: data.description,
      eventDate: data.event_date,
      coverPath: images[0]?.storagePath ?? null,
      imageCount: images.length,
    },
    images,
  }
}
