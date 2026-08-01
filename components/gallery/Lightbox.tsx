'use client'

import { useEffect, useRef, useState } from 'react'
import Image from 'next/image'
import type { AlbumImage } from '@/lib/albums'
import { mediaUrl } from '@/lib/media'

export function Lightbox({ images }: { images: AlbumImage[] }) {
  const [index, setIndex] = useState<number | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const triggerRefs = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    if (index === null) return

    // Move focus into the dialog as soon as it mounts, then keep Tab from
    // leaving it — there is exactly one focusable element (the close
    // button), so trapping focus is as simple as always refocusing it.
    closeButtonRef.current?.focus()

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setIndex(null)
      if (event.key === 'ArrowRight') {
        setIndex((current) => (current === null ? null : (current + 1) % images.length))
      }
      if (event.key === 'ArrowLeft') {
        setIndex((current) =>
          current === null ? null : (current - 1 + images.length) % images.length,
        )
      }
      if (event.key === 'Tab') {
        event.preventDefault()
        closeButtonRef.current?.focus()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [index, images.length])

  function close(openerIndex: number) {
    setIndex(null)
    // Return focus to the thumbnail that opened the dialog rather than
    // dropping it back to <body>.
    triggerRefs.current[openerIndex]?.focus()
  }

  const current = index === null ? null : images[index]

  return (
    <>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {images.map((image, i) => (
          <li key={image.id}>
            <button
              type="button"
              ref={(node) => {
                triggerRefs.current[i] = node
              }}
              aria-label={`Agrandir : ${image.altText || 'photo du club'}`}
              onClick={() => setIndex(i)}
              className="block w-full overflow-hidden rounded-sm"
            >
              <Image
                src={mediaUrl(image.storagePath)}
                alt={image.altText}
                width={image.width}
                height={image.height}
                className="h-40 w-full object-cover transition-transform hover:scale-105"
              />
            </button>
          </li>
        ))}
      </ul>

      {current && index !== null && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={current.altText || 'Photo agrandie'}
          onClick={() => close(index)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-nuit/95 p-6"
        >
          <Image
            src={mediaUrl(current.storagePath)}
            alt={current.altText}
            width={current.width}
            height={current.height}
            onClick={(event) => event.stopPropagation()}
            className="max-h-full w-auto object-contain"
          />
          <button
            type="button"
            ref={closeButtonRef}
            aria-label="Fermer"
            onClick={(event) => {
              event.stopPropagation()
              close(index)
            }}
            className="label-caps absolute right-6 top-6 text-parchemin"
          >
            Fermer
          </button>
        </div>
      )}
    </>
  )
}
