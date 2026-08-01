'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Image from 'next/image'
import type { AlbumImage } from '@/lib/albums'
import { mediaUrl } from '@/lib/media'

export function Lightbox({ images }: { images: AlbumImage[] }) {
  const [index, setIndex] = useState<number | null>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)
  const triggerRefs = useRef<(HTMLButtonElement | null)[]>([])
  // Which thumbnail opened the dialog, so focus can return to it on close
  // regardless of which dismissal path was used (Escape, overlay click,
  // close button) or which image the user arrowed to in between.
  const openerIndexRef = useRef<number | null>(null)

  // The dialog is portaled straight under <body> so it can be marked as
  // the one interactive thing on the page: making an *ancestor* (e.g. the
  // <main> this component lives in) inert would cascade onto the dialog
  // too, so hiding the rest of the page from assistive tech only works if
  // the dialog is not a descendant of what gets hidden. Created lazily via
  // useState (not an effect) so it exists the moment it's needed for a
  // render, rather than one render behind.
  const [portalNode] = useState<HTMLDivElement | null>(() =>
    typeof document === 'undefined' ? null : document.createElement('div'),
  )

  useEffect(() => {
    if (!portalNode) return
    document.body.appendChild(portalNode)
    return () => {
      document.body.removeChild(portalNode)
    }
  }, [portalNode])

  useEffect(() => {
    if (index === null) return

    // Move focus into the dialog as soon as it mounts, then keep Tab from
    // leaving it — there is exactly one focusable element (the close
    // button), so trapping focus is as simple as always refocusing it.
    closeButtonRef.current?.focus()

    // Hide every other landmark on the page (header, thumbnail grid,
    // footer, …) from assistive tech while the dialog is open, so a
    // screen-reader user navigating by virtual cursor or swipe can't reach
    // and activate background content the way Tab-trapping alone prevents
    // for keyboard users.
    const others = Array.from(document.body.children).filter((el) => el !== portalNode)
    others.forEach((el) => {
      el.setAttribute('inert', '')
      el.setAttribute('aria-hidden', 'true')
    })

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
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      others.forEach((el) => {
        el.removeAttribute('inert')
        el.removeAttribute('aria-hidden')
      })
    }
  }, [index, images.length, portalNode])

  // Restoring focus to the opening thumbnail has to happen *after* the DOM
  // has committed the close and the effect above has stripped `inert` from
  // the background — an inert subtree cannot receive focus, so calling
  // .focus() synchronously inside the click handler that also calls
  // setIndex(null) is a no-op (the state update is batched; the cleanup
  // that removes `inert` hasn't run yet). React guarantees every effect
  // cleanup from the previous commit runs before any effect body for the
  // next commit, so by the time this effect's body runs, the trigger is
  // guaranteed to be focusable again.
  useEffect(() => {
    if (index !== null) return
    const openerIndex = openerIndexRef.current
    if (openerIndex === null) return
    openerIndexRef.current = null
    triggerRefs.current[openerIndex]?.focus()
  }, [index])

  function open(i: number) {
    openerIndexRef.current = i
    setIndex(i)
  }

  const current = index === null ? null : images[index]

  return (
    <>
      {images.length === 0 ? (
        <p className="text-secondaire">Aucune photo dans cet album pour le moment.</p>
      ) : (
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {images.map((image, i) => (
          <li key={image.id}>
            <button
              type="button"
              ref={(node) => {
                triggerRefs.current[i] = node
              }}
              aria-label={`Agrandir : ${image.altText || 'photo du club'}`}
              onClick={() => open(i)}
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
      )}

      {current &&
        index !== null &&
        portalNode &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label={current.altText || 'Photo agrandie'}
            onClick={() => setIndex(null)}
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
                setIndex(null)
              }}
              className="label-caps absolute right-6 top-6 text-parchemin"
            >
              Fermer
            </button>
          </div>,
          portalNode,
        )}
    </>
  )
}
