'use client'

import { useActionState, useState, useTransition } from 'react'
import { MediaUploader, type UploadedImage } from './MediaUploader'
import { mediaUrl } from '@/lib/media'
import {
  saveAlbum,
  addImages,
  deleteImage,
  updateImageAlt,
} from '@/app/admin/galerie/actions'

export type AlbumImageValue = {
  id: string
  storagePath: string
  altText: string
  width: number
  height: number
}

export type AlbumFormValues = {
  id?: string
  title: string
  description: string
  eventDate: string | null
}

type FormState = { error?: string; saved?: boolean }

export function AlbumEditor({
  initial,
  images: initialImages = [],
}: {
  initial?: AlbumFormValues
  images?: AlbumImageValue[]
}) {
  const [images, setImages] = useState<AlbumImageValue[]>(initialImages)
  const [, startTransition] = useTransition()

  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await saveAlbum(formData)
      return result ?? { saved: true }
    },
    {},
  )

  function handleUploaded(uploads: UploadedImage[]) {
    if (!initial?.id) return
    const albumId = initial.id

    // Optimistic: show the new thumbnails immediately rather than waiting
    // for a full page reload, since addImages doesn't return the rows it
    // just inserted.
    setImages((current) => [
      ...current,
      ...uploads.map((upload, i) => ({
        id: `pending-${Date.now()}-${i}`,
        storagePath: upload.path,
        altText: '',
        width: upload.width,
        height: upload.height,
      })),
    ])

    startTransition(() => {
      void addImages(albumId, uploads)
    })
  }

  function handleDelete(imageId: string) {
    setImages((current) => current.filter((image) => image.id !== imageId))
    startTransition(() => {
      void deleteImage(imageId)
    })
  }

  function handleAltChange(imageId: string, altText: string) {
    setImages((current) =>
      current.map((image) => (image.id === imageId ? { ...image, altText } : image)),
    )
    startTransition(() => {
      void updateImageAlt(imageId, altText)
    })
  }

  return (
    <div className="flex flex-col gap-10">
      <form action={formAction} className="flex flex-col gap-5">
        {initial?.id && <input type="hidden" name="id" value={initial.id} />}

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Titre</span>
          <input
            name="title"
            required
            defaultValue={initial?.title}
            className="rounded-sm border border-foret/25 px-3 py-2 text-lg"
          />
        </label>

        <div className="flex flex-col gap-1">
          <label className="label-caps text-foret" htmlFor="description">
            Description
          </label>
          <textarea
            id="description"
            name="description"
            required
            rows={3}
            defaultValue={initial?.description}
            className="rounded-sm border border-foret/25 px-3 py-2"
          />
        </div>

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Date de l&apos;événement</span>
          <input
            type="date"
            name="eventDate"
            defaultValue={initial?.eventDate ?? ''}
            className="w-fit rounded-sm border border-foret/25 px-3 py-2"
          />
        </label>

        {state.error && (
          <p role="alert" className="text-sm text-alerte">
            {state.error}
          </p>
        )}
        {state.saved && (
          <p role="status" className="text-sm text-foret">
            Album enregistré.
          </p>
        )}

        <button
          type="submit"
          disabled={pending}
          className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
        >
          {pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </form>

      {initial?.id && (
        <div className="flex flex-col gap-5">
          <MediaUploader
            label="Photos de l'album"
            prefix={`gallery/${initial.id}`}
            multiple
            onUploaded={handleUploaded}
          />

          {images.length > 0 && (
            <ul className="grid gap-4 sm:grid-cols-2 md:grid-cols-3">
              {images.map((image) => (
                <li key={image.id} className="flex flex-col gap-2 rounded-sm border border-foret/15 p-3">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={mediaUrl(image.storagePath)}
                    alt={image.altText}
                    className="h-32 w-full rounded-sm object-cover"
                  />
                  <label className="flex flex-col gap-1">
                    <span className="label-caps text-foret">Texte alternatif</span>
                    <input
                      defaultValue={image.altText}
                      onBlur={(event) => handleAltChange(image.id, event.target.value)}
                      className="rounded-sm border border-foret/25 px-2 py-1 text-sm"
                    />
                  </label>
                  <button
                    type="button"
                    onClick={() => handleDelete(image.id)}
                    className="label-caps self-start text-alerte"
                  >
                    Supprimer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
