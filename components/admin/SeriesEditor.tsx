'use client'

import { useActionState, useState } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import { editorExtensions } from '@/lib/tiptap/extensions'
import { EditorToolbar } from './EditorToolbar'
import {
  saveSeries,
  deleteSeries,
  addSeriesException,
  removeSeriesException,
} from '@/app/admin/agenda/actions'
import { expandSeries, type EventSeries } from '@/lib/recurrence'
import { parisInstant, formatParisDate } from '@/lib/paris-time'
import type { TipTapDoc } from '@/lib/tiptap/render'

export type EventCategory = { slug: string; label: string }

export type SeriesFormValues = {
  id?: string
  title: string
  excerpt: string
  place: string
  categorySlug: string
  content: TipTapDoc
  visibility: 'brouillon' | 'membres' | 'public'
  weekday: number
  startsTime: string
  endsTime: string
  seasonStart: string
  seasonEnd: string
}

export type SeriesException = { cancelledOn: string; reason: string | null }

const EMPTY_DOC: TipTapDoc = { type: 'doc', content: [] }

const WEEKDAYS = [
  { value: 1, label: 'Lundi' },
  { value: 2, label: 'Mardi' },
  { value: 3, label: 'Mercredi' },
  { value: 4, label: 'Jeudi' },
  { value: 5, label: 'Vendredi' },
  { value: 6, label: 'Samedi' },
  { value: 7, label: 'Dimanche' },
]

// No `saved` field: saveSeries redirect()s on success, same reasoning as
// EventEditor's FormState — the success path never returns to this action,
// so a rendered "saved" state was dead code.
type FormState = { error?: string }

/** Parse a 'YYYY-MM-DD' string into the instant of its Paris midnight. */
function dateStringToParisMidnight(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return parisInstant(year, month, day, 0, 0)
}

/** The instant just after a 'YYYY-MM-DD' date's last moment in Paris — the
 * exclusive upper bound expandSeries wants. Date.UTC-based arithmetic (via
 * parisInstant → Date.UTC internally) normalises day+1 across month and
 * year boundaries on its own. */
function dayAfterParisMidnight(value: string): Date {
  const [year, month, day] = value.split('-').map(Number)
  return parisInstant(year, month, day + 1, 0, 0)
}

function formatCancelledOn(value: string): string {
  return formatParisDate(dateStringToParisMidnight(value))
}

/**
 * Deliberately its own top-level `<form>`, a sibling of the row rather than
 * nested inside the save form — the same reasoning as DeleteEventButton.
 * Also its own component (not inlined in the .map() below) so each row's
 * useActionState call is a legal top-level hook call for that row's own
 * component instance, not a hook called from inside a loop.
 */
function RemoveExceptionForm({ seriesId, cancelledOn }: { seriesId: string; cancelledOn: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await removeSeriesException(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <form action={formAction} className="flex items-center gap-2">
      <input type="hidden" name="seriesId" value={seriesId} />
      <input type="hidden" name="cancelledOn" value={cancelledOn} />
      <button
        type="submit"
        disabled={pending}
        className="label-caps text-xs text-secondaire hover:text-foret disabled:opacity-60"
        onClick={(e) => {
          // Same confirmation both delete buttons on this page already
          // require: restoring a cancelled session puts it back on the
          // public calendar immediately, on redirect, with no undo.
          if (!confirm(`Rétablir la séance du ${formatCancelledOn(cancelledOn)} ?`)) {
            e.preventDefault()
          }
        }}
      >
        {pending ? 'Retrait…' : 'Retirer'}
      </button>
      {state.error && <p role="alert" className="text-xs text-alerte">{state.error}</p>}
    </form>
  )
}

export function SeriesEditor({
  categories,
  initial,
  exceptions,
}: {
  categories: EventCategory[]
  initial?: SeriesFormValues
  exceptions?: SeriesException[]
}) {
  const [visibility, setVisibility] = useState<'brouillon' | 'membres' | 'public'>(
    initial?.visibility ?? 'brouillon',
  )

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
      const result = await saveSeries(formData)
      return result ?? {}
    },
    {},
  )

  const [deleteState, deleteAction, deletePending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await deleteSeries(formData)
      return result ?? {}
    },
    {},
  )

  const [addState, addAction, addPending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await addSeriesException(formData)
      return result ?? {}
    },
    {},
  )

  // Captured once as a plain const, not repeated `initial?.id` accesses:
  // TypeScript narrows a stable const through closures (the .map() below in
  // particular), but it does not narrow a property access the same way.
  const editingId = initial?.id

  // The point of this count, per the brief: an admin sees the effect of a
  // cancellation before trusting it. Computed from `initial` and
  // `exceptions` — both server-fetched props that only change across a
  // redirect round-trip (add/removeSeriesException redirect back to this
  // page) — not from live, unsaved form edits.
  let remainingCount: number | null = null
  if (editingId) {
    const categoryLabel = categories.find((c) => c.slug === initial.categorySlug)?.label ?? ''
    const seriesForExpansion: EventSeries = {
      id: editingId,
      title: initial.title,
      categorySlug: initial.categorySlug,
      categoryLabel,
      place: initial.place,
      weekday: initial.weekday,
      startsTime: initial.startsTime,
      endsTime: initial.endsTime || null,
      seasonStart: initial.seasonStart,
      seasonEnd: initial.seasonEnd,
    }
    remainingCount = expandSeries(
      seriesForExpansion,
      (exceptions ?? []).map((e) => e.cancelledOn),
      dateStringToParisMidnight(initial.seasonStart),
      dayAfterParisMidnight(initial.seasonEnd),
    ).length
  }

  return (
    <>
      <form action={formAction} className="flex flex-col gap-5">
        {editingId && <input type="hidden" name="id" value={editingId} />}

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Titre</span>
          <input name="title" required defaultValue={initial?.title}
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

        <label className="flex flex-col gap-1">
          <span className="label-caps text-foret">Jour</span>
          <select name="weekday" required defaultValue={initial?.weekday ?? ''}
            className="rounded-sm border border-foret/25 px-3 py-2">
            <option value="" disabled>
              Choisir un jour
            </option>
            {WEEKDAYS.map((day) => (
              <option key={day.value} value={day.value}>
                {day.label}
              </option>
            ))}
          </select>
        </label>

        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1">
            <span className="label-caps text-foret">Heure de début</span>
            <input type="time" name="startsTime" required defaultValue={initial?.startsTime}
              className="rounded-sm border border-foret/25 px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label-caps text-foret">Heure de fin</span>
            <input type="time" name="endsTime" defaultValue={initial?.endsTime}
              className="rounded-sm border border-foret/25 px-3 py-2" />
          </label>
        </div>

        <div className="flex flex-wrap gap-4">
          <label className="flex flex-col gap-1">
            <span className="label-caps text-foret">Début de saison</span>
            <input type="date" name="seasonStart" required defaultValue={initial?.seasonStart}
              className="rounded-sm border border-foret/25 px-3 py-2" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="label-caps text-foret">Fin de saison</span>
            <input type="date" name="seasonEnd" required defaultValue={initial?.seasonEnd}
              className="rounded-sm border border-foret/25 px-3 py-2" />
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

        <button type="submit" disabled={pending}
          className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60">
          {pending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </form>

      {editingId && (
        <form
          action={deleteAction}
          className="mt-6"
        >
          <input type="hidden" name="id" value={editingId} />
          <button
            type="submit"
            disabled={deletePending}
            className="label-caps text-secondaire hover:text-foret disabled:opacity-60"
            onClick={(e) => {
              if (
                !confirm(
                  `Supprimer définitivement « ${initial?.title ?? ''} » et toutes ses dates annulées ?`,
                )
              ) {
                e.preventDefault()
              }
            }}
          >
            {deletePending ? 'Suppression…' : 'Supprimer'}
          </button>
          {deleteState.error && (
            <p role="alert" className="text-sm text-alerte">
              {deleteState.error}
            </p>
          )}
        </form>
      )}

      {editingId && (
        <section className="mt-10 flex flex-col gap-4">
          <h2 className="text-xl text-foret">Dates annulées</h2>

          {remainingCount !== null && (
            <p className="text-sm text-secondaire">
              {remainingCount} séance{remainingCount === 1 ? '' : 's'} restante
              {remainingCount === 1 ? '' : 's'} sur la saison.
            </p>
          )}

          {!exceptions?.length ? (
            <p className="text-sm text-secondaire">Aucune date annulée.</p>
          ) : (
            <ul className="divide-y divide-foret/10">
              {exceptions.map((exception) => (
                <li key={exception.cancelledOn} className="flex items-center gap-4 py-2">
                  <span>{formatCancelledOn(exception.cancelledOn)}</span>
                  {exception.reason && (
                    <span className="text-sm text-secondaire">{exception.reason}</span>
                  )}
                  <span className="ml-auto">
                    <RemoveExceptionForm
                      seriesId={editingId}
                      cancelledOn={exception.cancelledOn}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}

          <form action={addAction} className="flex flex-wrap items-end gap-4">
            <input type="hidden" name="seriesId" value={editingId} />
            <label className="flex flex-col gap-1">
              <span className="label-caps text-foret">Date à annuler</span>
              <input
                type="date"
                name="cancelledOn"
                required
                className="rounded-sm border border-foret/25 px-3 py-2"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="label-caps text-foret">Motif</span>
              <input
                name="reason"
                className="rounded-sm border border-foret/25 px-3 py-2"
              />
            </label>
            <button
              type="submit"
              disabled={addPending}
              className="label-caps rounded-sm bg-foret px-5 py-2.5 font-semibold text-parchemin disabled:opacity-60"
            >
              {addPending ? 'Enregistrement…' : 'Annuler cette date'}
            </button>
          </form>
          {addState.error && (
            <p role="alert" className="text-sm text-alerte">
              {addState.error}
            </p>
          )}
        </section>
      )}
    </>
  )
}
