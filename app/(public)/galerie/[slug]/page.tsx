import { notFound } from 'next/navigation'
import { getAlbum } from '@/lib/albums'
import { Lightbox } from '@/components/gallery/Lightbox'

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const result = await getAlbum(slug)
  if (!result) return {}
  return { title: result.album.title, description: result.album.description }
}

export default async function AlbumPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const result = await getAlbum(slug)

  if (!result) notFound()

  return (
    <>
      <h1 className="mb-3 text-4xl">{result.album.title}</h1>
      {result.album.description && (
        <p className="mb-8 max-w-2xl text-secondaire">{result.album.description}</p>
      )}
      <Lightbox images={result.images} />
    </>
  )
}
