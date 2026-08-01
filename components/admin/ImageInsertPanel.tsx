'use client'

import { useId, useState } from 'react'
import type { Editor } from '@tiptap/react'
import { MediaUploader, type UploadedImage } from './MediaUploader'

/**
 * Toolbar-triggered panel for inserting a photo inside the article body
 * (distinct from MediaUploader's other use in PostEditor, the cover image).
 *
 * Alt text is required before the photo can be inserted — an article photo
 * is content, and a screen-reader user should hear what it shows. The
 * "Image décorative" checkbox is the one deliberate escape hatch: checking
 * it explicitly permits an empty alt, rather than an empty field silently
 * doing the same thing.
 */
export function ImageInsertPanel({ editor }: { editor: Editor | null }) {
  const [open, setOpen] = useState(false)
  const [uploaded, setUploaded] = useState<UploadedImage | null>(null)
  const [alt, setAlt] = useState('')
  const [decorative, setDecorative] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const altId = useId()
  const helpId = useId()

  function reset() {
    setUploaded(null)
    setAlt('')
    setDecorative(false)
    setError(null)
  }

  function close() {
    setOpen(false)
    reset()
  }

  function handleInsert() {
    if (!editor || !uploaded) return
    if (!decorative && !alt.trim()) {
      setError('Ajoutez un texte alternatif, ou cochez « Image décorative ».')
      return
    }

    editor
      .chain()
      .focus()
      .insertContent({
        type: 'image',
        attrs: {
          src: uploaded.path,
          alt: decorative ? '' : alt.trim(),
          width: uploaded.width,
          height: uploaded.height,
        },
      })
      .run()

    close()
  }

  if (!editor) return null

  return (
    <div className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="label-caps rounded-sm border border-foret/25 px-3 py-1.5"
      >
        Image
      </button>

      {open && (
        <div className="flex flex-col gap-3 rounded-sm border border-laiton/40 bg-parchemin p-4">
          <MediaUploader
            label="Photo à insérer"
            prefix="posts"
            onUploaded={(uploads) => {
              setError(null)
              setUploaded(uploads[0] ?? null)
            }}
          />

          <div className="flex flex-col gap-1">
            <label className="label-caps text-foret" htmlFor={altId}>
              Texte alternatif
            </label>
            <input
              id={altId}
              value={alt}
              onChange={(event) => setAlt(event.target.value)}
              disabled={decorative}
              aria-describedby={helpId}
              className="rounded-sm border border-foret/25 px-3 py-2 disabled:opacity-60"
            />
            <span id={helpId} className="text-xs text-secondaire">
              Décrivez ce que montre la photo, pour les personnes qui utilisent un lecteur
              d&apos;écran.
            </span>
          </div>

          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={decorative}
              onChange={(event) => {
                setDecorative(event.target.checked)
                setError(null)
              }}
            />
            <span>Image décorative (sans texte alternatif)</span>
          </label>

          {error && (
            <p role="alert" className="text-sm text-alerte">
              {error}
            </p>
          )}

          <div className="flex gap-3">
            <button
              type="button"
              disabled={!uploaded}
              onClick={handleInsert}
              className="label-caps rounded-sm bg-foret px-4 py-2 font-semibold text-parchemin disabled:opacity-60"
            >
              Insérer
            </button>
            <button type="button" onClick={close} className="label-caps text-foret">
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
