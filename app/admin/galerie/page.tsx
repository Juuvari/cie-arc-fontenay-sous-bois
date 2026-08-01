import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'

export const metadata = { title: 'Galerie' }

export default async function AdminGaleriePage() {
  const supabase = await createServerClient()
  const { data: albums } = await supabase
    .from('gallery_albums')
    .select('id, title, event_date, gallery_images!gallery_images_album_id_fkey(id)')
    .order('created_at', { ascending: false })

  return (
    <>
      <div className="mb-8 flex items-center justify-between">
        <h1 className="text-3xl">Galerie</h1>
        <Link
          href="/admin/galerie/nouveau"
          className="label-caps rounded-sm bg-foret px-5 py-2.5 font-semibold text-parchemin"
        >
          Nouvel album
        </Link>
      </div>

      {!albums?.length ? (
        <p className="text-secondaire">Aucun album pour le moment.</p>
      ) : (
        <ul className="divide-y divide-foret/10">
          {albums.map((album) => {
            const imageCount = ((album.gallery_images ?? []) as { id: string }[]).length
            return (
              <li key={album.id} className="flex items-center gap-4 py-3">
                <Link
                  href={`/admin/galerie/${album.id}`}
                  className="font-serif text-lg text-foret hover:text-sauge"
                >
                  {album.title}
                </Link>
                <span className="label-caps ml-auto text-secondaire">
                  {imageCount} photo{imageCount > 1 ? 's' : ''}
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
