'use client'

import { useEffect, useId, useRef, useState } from 'react'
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
 *
 * Deliberately not a role="dialog" modal — see .superpowers/sdd for why a
 * plain expanding panel (aria-expanded on the trigger) was judged
 * sufficient here rather than reimplementing focus-trapping.
 */
export function ImageInsertPanel({ editor }: { editor: Editor | null }) {
  const [open, setOpen] = useState(false)
  const [uploaded, setUploaded] = useState<UploadedImage | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [alt, setAlt] = useState('')
  const [decorative, setDecorative] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const altId = useId()
  const helpId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)

  // Move focus into the panel's first field the moment it opens, rather
  // than leaving focus on the toggle button — MediaUploader doesn't forward
  // a ref, so the first real input inside the panel is found by query
  // instead.
  useEffect(() => {
    if (!open) return
    panelRef.current?.querySelector<HTMLElement>('input')?.focus()
  }, [open])

  function reset() {
    setUploaded(null)
    setNotice(null)
    setAlt('')
    setDecorative(false)
    setError(null)
  }

  // `returnFocus` is false after a successful insert: editor.chain().focus()
  // has already moved focus into the article body, and reclaiming it for
  // the toggle button would fight that. Escape and Annuler both want the
  // opposite — the panel is going away without anything happening, so focus
  // should visibly return to the control that opened it.
  function close(returnFocus = true) {
    setOpen(false)
    reset()
    if (returnFocus) triggerRef.current?.focus()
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

    close(false)
  }

  if (!editor) return null

  return (
    <div className="flex flex-col gap-3">
      <button
        ref={triggerRef}
        type="button"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="label-caps rounded-sm border border-foret/25 px-3 py-1.5"
      >
        Image
      </button>

      {open && (
        <div
          ref={panelRef}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            event.stopPropagation()
            close()
          }}
          className="flex flex-col gap-3 rounded-sm border border-laiton/40 bg-parchemin p-4"
        >
          <MediaUploader
            label="Photo à insérer"
            prefix="posts"
            onUploaded={(uploads) => {
              setError(null)
              setUploaded(uploads[0] ?? null)
              // The picker itself isn't set to `multiple`, but a drag-and-drop
              // of several files can still hand back more than one upload —
              // rather than silently keeping only the first, say so.
              setNotice(
                uploads.length > 1
                  ? 'Plusieurs photos ont été envoyées ; seule la première sera insérée.'
                  : null,
              )
            }}
          />

          {notice && (
            <p role="status" className="text-sm text-secondaire">
              {notice}
            </p>
          )}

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
            <button type="button" onClick={() => close()} className="label-caps text-foret">
              Annuler
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
