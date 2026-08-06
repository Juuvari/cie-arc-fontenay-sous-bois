'use client'

import { useActionState, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { editorExtensions } from '@/lib/tiptap/extensions'
import { EditorToolbar } from './EditorToolbar'
import { saveEvent, deleteEvent } from '@/app/admin/agenda/actions'
import type { TipTapDoc } from '@/lib/tiptap/render'

export type EventCategory = { slug: string; label: string }

export type EventFormValues = {
  id?: string
  title: string
  excerpt: string
  place: string
  categorySlug: string
  content: TipTapDoc
  startsDate: string
  startsTime: string
  endsDate: string
  endsTime: string
  allDay: boolean
  visibility: 'brouillon' | 'membres' | 'public'
}

const EMPTY_DOC: TipTapDoc = { type: 'doc', content: [] }

type FormState = { error?: string; saved?: boolean }

export function EventEditor({
  categories,
  initial,
}: {
  categories: EventCategory[]
  initial?: EventFormValues
}) {
  const [allDay, setAllDay] = useState(initial?.allDay ?? false)
  const [visibility, setVisibility] = useState<'brouillon' | 'membres' | 'public'>(
    initial?.visibility ?? 'brouillon',
  )
  const [title, setTitle] = useState(initial?.title ?? '')

  const editor = useEditor({
    extensions: editorExtensions,
    content: initial?.content ?? EMPTY_DOC,
    immediatelyRender: false,
    editorProps: {
      attributes: {
        'aria-label': 'Contenu',
        'aria-multiline': 'true',
        role: 'textbox',
        class: 'prose-club min-h-64 p-4 focus:outline-none',
      },
    },
  })

  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      formData.set('content', JSON.stringify(editor?.getJSON() ?? EMPTY_DOC))
      const result = await saveEvent(formData)
      return result ?? { saved: true }
    },
    {},
  )

  return (
    <form action={formAction} className="flex flex-col gap-5">
      {initial?.id && <input type="hidden" name="id" value={initial.id} />}

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Titre</span>
        <input name="title" required value={title} onChange={(e) => setTitle(e.target.value)}
          className="rounded-sm border border-foret/25 px-3 py-2 text-lg" />
      </label>

      <div className="flex flex-col gap-1">
        <label className="label-caps text-foret" htmlFor="excerpt">
          Chapô
        </label>
        <textarea id="excerpt" name="excerpt" rows={2} defaultValue={initial?.excerpt}
          className="rounded-sm border border-foret/25 px-3 py-2" />
      </div>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Lieu</span>
        <input name="place" defaultValue={initial?.place}
          className="rounded-sm border border-foret/25 px-3 py-2" />
      </label>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Catégorie</span>
        <select name="categorySlug" required defaultValue={initial?.categorySlug ?? ''}
          className="rounded-sm border border-foret/25 px-3 py-2">
          <option value="" disabled>
            Choisir une catégorie
          </option>
          {categories.map((category) => (
            <option key={category.slug} value={category.slug}>
              {category.label}
            </option>
          ))}
        </select>
      </label>

      <label className="flex items-center gap-2">
        <input type="checkbox" name="allDay" checked={allDay}
          onChange={(e) => setAllDay(e.target.checked)} />
        <span>Journée entière</span>
      </label>

      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Date</span>
          <input type="date" name="startsDate" required defaultValue={initial?.startsDate}
            className="rounded-sm border border-foret/25 px-3 py-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Heure de début</span>
          <input type="time" name="startsTime" disabled={allDay} defaultValue={initial?.startsTime}
            className="rounded-sm border border-foret/25 px-3 py-2 disabled:opacity-50" />
        </label>
      </div>

      <div className="flex flex-wrap gap-4">
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Fin</span>
          <input type="date" name="endsDate" defaultValue={initial?.endsDate}
            className="rounded-sm border border-foret/25 px-3 py-2" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Heure de fin</span>
          <input type="time" name="endsTime" disabled={allDay} defaultValue={initial?.endsTime}
            className="rounded-sm border border-foret/25 px-3 py-2 disabled:opacity-50" />
        </label>
      </div>

      <div>
        <span className="label-caps mb-1 block text-foret">Contenu</span>
        <div className="rounded-sm border border-foret/25 bg-parchemin-2">
          <EditorToolbar editor={editor} />
          <EditorContent editor={editor} />
        </div>
      </div>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Visibilité</span>
        <select name="visibility" value={visibility}
          onChange={(e) => setVisibility(e.target.value as typeof visibility)}
          className="rounded-sm border border-foret/25 px-3 py-2">
          <option value="brouillon">Brouillon</option>
          <option value="membres">Réservé aux membres</option>
          <option value="public">Public</option>
        </select>
      </label>

      {state.error && <p role="alert" className="text-sm text-alerte">{state.error}</p>}
      {state.saved && <p role="status" className="text-sm text-foret">Événement enregistré.</p>}

      <div className="flex items-center gap-6">
        <button type="submit" disabled={pending}
          className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60">
          {pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>

        {initial?.id && (
          <form
            action={async (formData) => {
              await deleteEvent(formData)
            }}
          >
            <input type="hidden" name="id" value={initial.id} />
            <button
              type="submit"
              className="label-caps text-secondaire hover:text-foret"
              // Cycle 1 shipped a one-click destructive "Refuser" on the member
              // screen and it was a review finding. Naming the target is the
              // difference between a confirmation and a speed bump.
              onClick={(e) => {
                if (!confirm(`Supprimer définitivement « ${title} » ?`)) e.preventDefault()
              }}
            >
              Supprimer
            </button>
          </form>
        )}
      </div>
    </form>
  )
}
