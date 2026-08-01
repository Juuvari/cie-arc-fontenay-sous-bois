import { AlbumEditor } from '@/components/admin/AlbumEditor'

export const metadata = { title: 'Nouvel album' }

export default function NewAlbumPage() {
  return (
    <>
      <h1 className="mb-8 text-3xl">Nouvel album</h1>
      <AlbumEditor />
    </>
  )
}
