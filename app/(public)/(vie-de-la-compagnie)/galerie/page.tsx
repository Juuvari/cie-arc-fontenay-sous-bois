import Link from 'next/link'
import Image from 'next/image'
import { listAlbums } from '@/lib/albums'
import { SectionHeading } from '@/components/ui/SectionHeading'
import { mediaUrl } from '@/lib/media'

export const metadata = { title: 'Galerie photos' }

export default async function GaleriePage() {
  const { albums, unavailable } = await listAlbums()

  return (
    <>
      <SectionHeading kicker="Vie de la compagnie" title="Galerie photos" level={1} />

      {unavailable ? (
        <p className="text-secondaire">
          La galerie est temporairement indisponible.
        </p>
      ) : albums.length === 0 ? (
        <p className="text-secondaire">Aucun album pour le moment.</p>
      ) : (
        <ul className="grid gap-6 md:grid-cols-3">
          {albums.map((album) => (
            <li key={album.id}>
              <Link href={`/galerie/${album.slug}`} className="group block">
                {album.coverPath ? (
                  <Image
                    src={mediaUrl(album.coverPath)}
                    alt=""
                    width={600}
                    height={400}
                    className="mb-3 h-44 w-full rounded-sm object-cover"
                  />
                ) : (
                  <div className="mb-3 h-44 w-full rounded-sm bg-parchemin-2" />
                )}
                <h2 className="text-lg group-hover:text-sauge">{album.title}</h2>
                <p className="label-caps mt-1 text-foret">
                  {album.imageCount} photo{album.imageCount > 1 ? 's' : ''}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  )
}
