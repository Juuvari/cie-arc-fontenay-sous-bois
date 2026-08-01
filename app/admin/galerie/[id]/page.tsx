import { notFound } from 'next/navigation'
import { createServerClient } from '@/lib/supabase/server'
import { AlbumEditor } from '@/components/admin/AlbumEditor'

export const metadata = { title: 'Modifier un album' }

export default async function EditAlbumPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  const { id } = await params
  const supabase = await createServerClient()

  const { data: album } = await supabase
    .from('gallery_albums')
    .select(
      'id, title, description, event_date, gallery_images!gallery_images_album_id_fkey(id, storage_path, alt_text, width, height, position)',
    )
    .eq('id', id)
    .maybeSingle()

  if (!album) notFound()

  const images = (
    (album.gallery_images ?? []) as {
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

  return (
    <>
      <h1 className="mb-8 text-3xl">Modifier l&apos;album</h1>
      <AlbumEditor
        initial={{
          id: album.id,
          title: album.title,
          description: album.description,
          eventDate: album.event_date,
        }}
        images={images}
      />
    </>
  )
}
