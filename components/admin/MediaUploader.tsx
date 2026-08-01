'use client'

import { useId, useState } from 'react'
import { createBrowserClient } from '@/lib/supabase/client'
import { downscaleImage } from '@/lib/images'

export type UploadedImage = { path: string; width: number; height: number }

type FileState = {
  name: string
  status: 'pending' | 'uploading' | 'done' | 'error'
  message?: string
}

// A volunteer uploading photos on patchy club wifi should see French, not
// whatever string the browser or Supabase's client happened to throw (e.g.
// "Failed to fetch"). Recognise the failure modes we actually expect and
// fall back to a generic French message for anything else, rather than
// surfacing the raw error text.
function toFrenchUploadError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error)
  const lower = raw.toLowerCase()

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('network request failed')) {
    return 'connexion interrompue'
  }
  if (lower.includes('the operation was aborted') || lower.includes('aborterror')) {
    return 'envoi interrompu'
  }
  if (lower.includes('payload too large') || lower.includes('exceeded the maximum allowed size')) {
    return 'fichier trop volumineux'
  }
  if (lower.includes('impossible de préparer') || lower.includes('la conversion de l’image') || lower.includes('la conversion de l\'image')) {
    return raw
  }

  return 'une erreur est survenue'
}

export function MediaUploader({
  label,
  prefix,
  multiple = false,
  onUploaded,
}: {
  label: string
  prefix: string
  multiple?: boolean
  onUploaded: (uploads: UploadedImage[]) => void
}) {
  const inputId = useId()
  const [files, setFiles] = useState<FileState[]>([])
  const [failed, setFailed] = useState<File[]>([])

  async function uploadAll(selected: File[]) {
    setFiles(selected.map((file) => ({ name: file.name, status: 'pending' })))
    setFailed([])

    const supabase = createBrowserClient()
    const succeeded: UploadedImage[] = []
    const failures: File[] = []

    for (const [index, file] of selected.entries()) {
      setFiles((current) =>
        current.map((entry, i) => (i === index ? { ...entry, status: 'uploading' } : entry)),
      )

      try {
        const { blob, width, height } = await downscaleImage(file)
        const path = `${prefix}/${crypto.randomUUID()}.webp`

        const { error } = await supabase.storage
          .from('media')
          .upload(path, blob, { contentType: 'image/webp' })

        if (error) throw error

        succeeded.push({ path, width, height })
        setFiles((current) =>
          current.map((entry, i) => (i === index ? { ...entry, status: 'done' } : entry)),
        )
      } catch (error) {
        // Keep going. Losing nine uploads because the tenth failed is the
        // behaviour this loop exists to prevent.
        failures.push(file)
        setFiles((current) =>
          current.map((entry, i) =>
            i === index
              ? { ...entry, status: 'error', message: toFrenchUploadError(error) }
              : entry,
          ),
        )
      }
    }

    setFailed(failures)
    if (succeeded.length) onUploaded(succeeded)
  }

  const doneCount = files.filter((file) => file.status === 'done').length

  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={inputId} className="label-caps text-foret">
        {label}
      </label>

      <input
        id={inputId}
        type="file"
        accept="image/*"
        multiple={multiple}
        onChange={(event) => {
          const selected = Array.from(event.target.files ?? [])
          if (selected.length) void uploadAll(selected)
        }}
        className="text-sm"
      />

      {files.length > 0 && (
        <>
          <p role="status" className="text-sm text-foret">
            {doneCount} image{doneCount > 1 ? 's' : ''} envoyée
            {doneCount > 1 ? 's' : ''} sur {files.length}.
          </p>

          <ul className="text-sm" aria-live="polite">
            {files.map((file) => (
              <li key={file.name} className={file.status === 'error' ? 'text-alerte' : 'text-secondaire'}>
                {file.name} —{' '}
                {file.status === 'done' && 'envoyée'}
                {file.status === 'uploading' && 'en cours…'}
                {file.status === 'pending' && 'en attente'}
                {file.status === 'error' && `échec : ${file.message}`}
              </li>
            ))}
          </ul>
        </>
      )}

      {failed.length > 0 && (
        <button
          type="button"
          onClick={() => void uploadAll(failed)}
          className="label-caps self-start rounded-sm border border-laiton px-4 py-2 text-foret"
        >
          Réessayer les {failed.length} échecs
        </button>
      )}
    </div>
  )
}
