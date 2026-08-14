'use client'

import { useActionState, useState } from 'react'
import {
  BULK_NOTE_MAX_LENGTH,
  formatSessionDate,
  MAX_BULK_UPDATE_SESSIONS,
  SLOT_LABELS,
} from '@/lib/sessions'
import type { RosterSession } from '@/lib/rosters'
import {
  addMemberToSession,
  deleteSession,
  generateRoster,
  removeMemberFromSession,
  updateSession,
  updateSessions,
} from '@/app/admin/agenda/permanences-actions'
import { RegistrantList, type Registrant } from '@/components/admin/RegistrantList'

type FormState = { error?: string | null }

const WEEKDAYS = [
  { value: 1, label: 'Lundi' },
  { value: 2, label: 'Mardi' },
  { value: 3, label: 'Mercredi' },
  { value: 4, label: 'Jeudi' },
  { value: 5, label: 'Vendredi' },
  { value: 6, label: 'Samedi' },
  { value: 0, label: 'Dimanche' },
]

/**
 * The four server actions this screen calls all return `{ error }` — none
 * of them redirect() the way saveEvent/saveSeries do — so, following
 * EventEditor/SeriesEditor's convention (app/admin/agenda/actions.ts),
 * every form here goes through useActionState rather than passing the
 * server action to `action` directly: a `<form action={fn}>` requires fn
 * to return void, and it is what surfaces `state.error` to the admin
 * instead of failing silently. This is the one deviation from the brief's
 * literal code, which passed the actions straight through and did not
 * render their error returns.
 */
function RemoveMemberForm({
  sessionId,
  memberId,
  memberName,
  eventId,
  eventSlug,
}: {
  sessionId: string
  memberId: string
  memberName: string
  eventId: string
  eventSlug: string
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await removeMemberFromSession(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <form action={formAction} className="flex items-center gap-1">
      <input type="hidden" name="sessionId" value={sessionId} />
      <input type="hidden" name="memberId" value={memberId} />
      <input type="hidden" name="eventId" value={eventId} />
      <input type="hidden" name="slug" value={eventSlug} />
      <span>{memberName}</span>
      <button
        type="submit"
        disabled={pending}
        aria-label={`Retirer ${memberName}`}
        className="text-sauge disabled:opacity-60"
      >
        ×
      </button>
      {state.error && <p role="alert" className="text-alerte">{state.error}</p>}
    </form>
  )
}

function GenerateRosterForm({ eventId, eventSlug }: { eventId: string; eventSlug: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await generateRoster(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <section className="mb-10 rounded-sm bg-parchemin-2 p-6">
      <h2 className="mb-4 text-xl">Générer des demi-journées</h2>
      <form action={formAction} className="space-y-4">
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />

        <div className="flex flex-wrap gap-4">
          <label className="block">
            <span className="label-caps block text-foret">Du</span>
            <input type="date" name="from" required className="mt-1 rounded-sm border p-2" />
          </label>
          <label className="block">
            <span className="label-caps block text-foret">Au</span>
            <input type="date" name="to" required className="mt-1 rounded-sm border p-2" />
          </label>
          <label className="block">
            <span className="label-caps block text-foret">Personnes par demi-journée</span>
            <input
              type="number"
              name="target"
              min={0}
              defaultValue={1}
              className="mt-1 w-24 rounded-sm border p-2"
            />
            {/* The club has not confirmed this number. Saying so on the
                screen is what keeps a placeholder from becoming a fact. */}
            <span className="mt-1 block text-secondaire">À confirmer avec le bureau.</span>
          </label>
        </div>

        <fieldset>
          <legend className="label-caps text-foret">Jours</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            {WEEKDAYS.map((day) => (
              <label key={day.value} className="flex items-center gap-2">
                <input type="checkbox" name="weekdays" value={day.value} />
                {day.label}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className="label-caps text-foret">Demi-journées</legend>
          <div className="mt-1 flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              <input type="checkbox" name="slots" value="matin" defaultChecked />
              {SLOT_LABELS.matin}
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="slots" value="apres_midi" defaultChecked />
              {SLOT_LABELS.apres_midi}
            </label>
          </div>
        </fieldset>

        <button
          type="submit"
          disabled={pending}
          className="label-caps inline-block rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
        >
          {pending ? 'Génération…' : 'Générer'}
        </button>
        <p className="text-secondaire">
          Relancer la génération ajoute les demi-journées manquantes sans toucher aux
          inscriptions existantes.
        </p>
        {state.error && <p role="alert" className="text-alerte">{state.error}</p>}
      </form>
    </section>
  )
}

function BulkSettingsForm({
  eventId,
  eventSlug,
  selectedIds,
}: {
  eventId: string
  eventSlug: string
  selectedIds: string[]
}) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => (await updateSessions(formData)) ?? {},
    {},
  )

  return (
    <section className="mb-8 rounded-sm bg-parchemin-2 p-4">
      <h2 className="mb-2 text-xl">Configurer plusieurs demi-journées</h2>
      <p className="mb-4 text-secondaire">
        Cochez les réglages à appliquer, puis les demi-journées concernées ci-dessous.
        Un réglage non coché n’est pas modifié.
      </p>

      <form
        action={formAction}
        className="flex flex-col gap-3"
        // A ticked "appliquer" beside an empty note is indistinguishable,
        // on the wire, from a deliberate "blank every note" — and that IS a
        // capability the spec wants (each setting has its own checkbox
        // rather than "blank means leave alone"). What's missing is only a
        // way to catch the *unintentional* case: a note field left empty
        // because nobody typed into it. Same precedent as the per-session
        // delete button below (deleteFormAction in SessionCard): a
        // confirm() that names exactly what will be destroyed, so a
        // publisher who really means it can still say yes.
        onSubmit={(event) => {
          const form = event.currentTarget
          const applyNote = (form.elements.namedItem('applyNote') as HTMLInputElement | null)
            ?.checked
          const note = (form.elements.namedItem('note') as HTMLInputElement | null)?.value ?? ''
          if (applyNote && note.trim() === '') {
            const count = selectedIds.length
            if (
              !confirm(
                `La note est vide : elle sera effacée sur ${count} demi-journée${count > 1 ? 's' : ''} sélectionnée${count > 1 ? 's' : ''}. Continuer ?`,
              )
            ) {
              event.preventDefault()
            }
          }
        }}
      >
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />
        {/* One hidden input per ticked half-day. Selection lives in React
            state rather than in the DOM, so the cards do not have to sit
            inside this form. */}
        {selectedIds.map((id) => (
          <input key={id} type="hidden" name="sessionIds" value={id} />
        ))}

        {/*
          Each setting is TWO controls — the "appliquer" checkbox and the
          state itself — and a <label> can only ever name its first
          labelable descendant. Wrapping both in one <label> (the shape this
          replaced) left target/note/publicRegistration/publicCapacity with
          no accessible name at all, and made clicking the visible setting
          text toggle the *apply* checkbox instead — the exact mis-click
          that closes every ticked half-day. Every control below therefore
          gets its own <label htmlFor> / id pair, this file's established
          convention (see EventEditor.tsx's `excerpt` field). Static ids are
          safe here: this bar renders once per page, unlike the per-session
          fields in SessionCard below which repeat once per card and must
          keep relying on implicit single-control label wrapping.
        */}
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex items-center gap-3">
            {/* The visible word stays exactly "Appliquer" — the explanatory
                paragraph below quotes it verbatim. The sr-only suffix is
                what keeps the four apply checkboxes from sharing one
                accessible name: without it, "Appliquer" alone would name
                all four identically, and a screen-reader user (or a
                getByLabel('Appliquer') query) could not tell them apart. */}
            <label className="flex items-center gap-2" htmlFor="applyTarget">
              <input type="checkbox" id="applyTarget" name="applyTarget" />
              <span className="label-caps text-foret">
                Appliquer<span className="sr-only"> Personnes</span>
              </span>
            </label>
            <label className="flex items-center gap-2" htmlFor="bulkTarget">
              <span className="label-caps text-foret">Personnes</span>
              <input
                type="number"
                id="bulkTarget"
                name="target"
                min={0}
                className="w-20 rounded-sm border p-2"
              />
            </label>
          </div>

          <div className="flex flex-1 items-center gap-3">
            <label className="flex items-center gap-2" htmlFor="applyNote">
              <input type="checkbox" id="applyNote" name="applyNote" />
              <span className="label-caps text-foret">
                Appliquer<span className="sr-only"> Note</span>
              </span>
            </label>
            <label className="flex flex-1 items-center gap-2" htmlFor="bulkNote">
              <span className="label-caps text-foret">Note</span>
              <input
                type="text"
                id="bulkNote"
                name="note"
                maxLength={BULK_NOTE_MAX_LENGTH}
                className="w-full rounded-sm border p-2"
              />
            </label>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2" htmlFor="applyPublicRegistration">
              <input type="checkbox" id="applyPublicRegistration" name="applyPublicRegistration" />
              <span className="label-caps text-foret">
                Appliquer<span className="sr-only"> Ouvert au public</span>
              </span>
            </label>
            <label className="flex items-center gap-2" htmlFor="bulkPublicRegistration">
              <span className="label-caps text-foret">Ouvert au public</span>
              <input type="checkbox" id="bulkPublicRegistration" name="publicRegistration" />
            </label>
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2" htmlFor="applyPublicCapacity">
              <input type="checkbox" id="applyPublicCapacity" name="applyPublicCapacity" />
              <span className="label-caps text-foret">
                Appliquer<span className="sr-only"> Places</span>
              </span>
            </label>
            <label className="flex items-center gap-2" htmlFor="bulkPublicCapacity">
              <span className="label-caps text-foret">Places</span>
              <input
                type="number"
                id="bulkPublicCapacity"
                name="publicCapacity"
                min={0}
                className="w-20 rounded-sm border p-2"
              />
            </label>
          </div>
        </div>

        <p className="text-secondaire">
          Ouvrir au public rend la note de ces demi-journées visible par tout le monde.
          Cocher « appliquer » sans cocher « ouvert au public » ferme les demi-journées
          sélectionnées.
        </p>

        <button
          type="submit"
          disabled={
            pending || selectedIds.length === 0 || selectedIds.length > MAX_BULK_UPDATE_SESSIONS
          }
          className="label-caps inline-block self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
        >
          {pending
            ? 'Application…'
            : // `> 1`, not `!== 1`: French takes the singular at zero, so
              // "0 demi-journée cochée" is correct. Every other count in
              // this codebase follows the same rule — Permanences.tsx's own
              // inscrit/inscrits count and PublicRegistration.tsx's
              // place(s) restante(s) both stay singular at zero too.
              `Appliquer aux ${selectedIds.length} demi-journée${selectedIds.length > 1 ? 's' : ''} cochée${selectedIds.length > 1 ? 's' : ''}`}
        </button>

        {selectedIds.length > MAX_BULK_UPDATE_SESSIONS && (
          // updateSessions refuses above this count outright — a publisher
          // must never be able to submit a selection the server will
          // certainly reject. This is why the message names the limit
          // rather than just saying "too many": the fix is to tick fewer,
          // and the number says how many fewer.
          <p role="alert" className="text-sm text-alerte">
            Trop de demi-journées sélectionnées ({selectedIds.length}). Décochez-en pour revenir
            à {MAX_BULK_UPDATE_SESSIONS} au maximum.
          </p>
        )}

        {state.error && (
          <p role="alert" className="text-sm text-alerte">
            {state.error}
          </p>
        )}

        {!pending && !state.error && state.error !== undefined && (
          // A write that can touch up to 200 rows at once is the one place
          // on this screen where "did that do anything?" is a real
          // question — the cards refresh via revalidateRoster(), but that
          // alone is easy to miss against thirty of them. role="status",
          // not "alert": this is a success confirmation, matching how
          // PublicRegistration.tsx announces its own confirmation.
          <p role="status" className="text-sm text-foret">
            Demi-journées mises à jour.
          </p>
        )}
      </form>
    </section>
  )
}

function SessionCard({
  session,
  eventId,
  eventSlug,
  members,
  registrants,
  checked,
  onToggle,
}: {
  session: RosterSession
  eventId: string
  eventSlug: string
  members: { id: string; displayName: string }[]
  registrants: Registrant[] | null
  checked: boolean
  onToggle: () => void
}) {
  const [updateState, updateFormAction, updatePending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await updateSession(formData)
      return result ?? {}
    },
    {},
  )
  const [addState, addFormAction, addPending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await addMemberToSession(formData)
      return result ?? {}
    },
    {},
  )
  const [deleteState, deleteFormAction, deletePending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await deleteSession(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <li className="rounded-sm bg-parchemin-2 p-4">
      <label className="mb-2 flex items-center gap-2">
        <input
          type="checkbox"
          checked={checked}
          onChange={onToggle}
          aria-label={`Sélectionner ${formatSessionDate(session.sessionDate)}, ${SLOT_LABELS[session.slot]}`}
        />
        <span className="label-caps text-foret">Sélectionner</span>
      </label>
      <p className="font-semibold text-foret">
        {formatSessionDate(session.sessionDate)} — {SLOT_LABELS[session.slot]}
      </p>

      <form action={updateFormAction} className="mt-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="sessionId" value={session.id} />
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />
        <label className="block">
          <span className="label-caps block text-foret">Personnes</span>
          <input
            type="number"
            name="target"
            min={0}
            defaultValue={session.target}
            className="mt-1 w-20 rounded-sm border p-2"
          />
        </label>
        <label className="block flex-1">
          <span className="label-caps block text-foret">Note</span>
          <input
            type="text"
            name="note"
            defaultValue={session.note}
            className="mt-1 w-full rounded-sm border p-2"
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            name="publicRegistration"
            defaultChecked={session.publicRegistration}
          />
          <span className="label-caps text-foret">Ouvert au public</span>
        </label>
        <label className="block">
          <span className="label-caps block text-foret">Places</span>
          <input
            type="number"
            name="publicCapacity"
            min={0}
            defaultValue={session.publicCapacity}
            className="mt-1 w-20 rounded-sm border p-2"
          />
        </label>
        <button
          type="submit"
          disabled={updatePending}
          className="label-caps rounded-sm border border-foret px-4 py-2 text-foret disabled:opacity-60"
        >
          {updatePending ? 'Enregistrement…' : 'Enregistrer'}
        </button>
      </form>
      {updateState.error && <p role="alert" className="mt-1 text-alerte">{updateState.error}</p>}

      <p className="mt-2 text-secondaire">
        Ouvrir au public rend la note de cette demi-journée visible par tout le monde.
      </p>

      {(session.publicRegistration || session.registrationCount > 0) && (
        <>
          <p className="mt-3 label-caps text-foret">
            Inscriptions externes — {session.registrationCount}/{session.publicCapacity}
          </p>
          {!session.publicRegistration && (
            // Un-ticking the box does not remove existing registrants — the
            // board still needs to see and, if necessary, cancel them. This
            // line is what keeps that state legible instead of silently
            // hidden, since the checkbox above now reads unchecked.
            <p className="mt-1 text-secondaire">
              Cette demi-journée est fermée, mais {session.registrationCount} inscription
              {session.registrationCount > 1 ? 's' : ''} subsiste
              {session.registrationCount > 1 ? 'nt' : ''}.
            </p>
          )}
          <RegistrantList registrants={registrants} eventId={eventId} eventSlug={eventSlug} />
        </>
      )}

      <p className="mt-3 label-caps text-foret">
        Inscrits — {session.memberIds.length}/{session.target}
      </p>
      <ul className="mt-1 flex flex-wrap gap-3">
        {session.memberIds.map((memberId, index) => (
          <li key={memberId}>
            <RemoveMemberForm
              sessionId={session.id}
              memberId={memberId}
              memberName={session.memberNames[index]}
              eventId={eventId}
              eventSlug={eventSlug}
            />
          </li>
        ))}
      </ul>

      <form action={addFormAction} className="mt-3 flex flex-wrap items-end gap-3">
        <input type="hidden" name="sessionId" value={session.id} />
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />
        <label className="block">
          <span className="label-caps block text-foret">Ajouter un membre</span>
          <select name="memberId" className="mt-1 rounded-sm border p-2" defaultValue="">
            <option value="" disabled>
              Choisir…
            </option>
            {members.map((member) => (
              <option key={member.id} value={member.id}>
                {member.displayName}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={addPending}
          className="label-caps rounded-sm border border-foret px-4 py-2 text-foret disabled:opacity-60"
        >
          {addPending ? 'Ajout…' : 'Ajouter'}
        </button>
      </form>
      {addState.error && <p role="alert" className="mt-1 text-alerte">{addState.error}</p>}

      <form action={deleteFormAction} className="mt-3">
        <input type="hidden" name="sessionId" value={session.id} />
        <input type="hidden" name="eventId" value={eventId} />
        <input type="hidden" name="slug" value={eventSlug} />
        <button
          type="submit"
          disabled={deletePending}
          className="label-caps text-sauge underline disabled:opacity-60"
          // "et ses inscriptions" alone was ambiguous between the member
          // roster and any visiting archers' registrations, and this
          // session cascades both away. Name them separately so the board
          // knows this also erases external archers' names, emails,
          // phones and clubs, not only members' signups.
          onClick={(e) => {
            if (
              !confirm(
                `Supprimer la demi-journée du ${formatSessionDate(session.sessionDate)} (${SLOT_LABELS[session.slot]}) et les inscriptions des membres et des archers visiteurs ?`,
              )
            ) {
              e.preventDefault()
            }
          }}
        >
          {deletePending ? 'Suppression…' : 'Supprimer cette demi-journée et ses inscriptions'}
        </button>
      </form>
      {deleteState.error && <p role="alert" className="mt-1 text-alerte">{deleteState.error}</p>}
    </li>
  )
}

export function RosterEditor({
  eventId,
  eventSlug,
  eventTitle,
  sessions,
  unavailable,
  members,
  registrants,
}: {
  eventId: string
  eventSlug: string
  eventTitle: string
  sessions: RosterSession[]
  unavailable: boolean
  members: { id: string; displayName: string }[]
  // null under a session's id means its list_session_registrations call
  // failed — a genuine "could not load", distinct from a session that was
  // never fetched at all (no key present, meaning it needs no registrants)
  // and from a session that was fetched and came back genuinely empty ([]).
  registrants: Record<string, Registrant[] | null>
}) {
  // Excluded rather than selected, deliberately. A useState initialiser
  // runs once, so a "selected" set seeded from the first render would not
  // include half-days created by a later generation — they would appear
  // unticked with no way to know why. Storing the exclusions means anything
  // new is ticked by default, which is what a publisher expects after
  // generating a fresh range.
  const [excluded, setExcluded] = useState<Set<string>>(() => new Set())

  const selectedIds = sessions.map((s) => s.id).filter((id) => !excluded.has(id))

  const toggle = (id: string) =>
    setExcluded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  return (
    <>
      <h1 className="mb-2 text-3xl">Permanences</h1>
      <p className="mb-8 text-secondaire">{eventTitle}</p>

      {unavailable && (
        <p className="mb-8 rounded-sm bg-parchemin-2 p-4 font-semibold text-foret">
          Les demi-journées existantes n&apos;ont pas pu être chargées. La liste ci-dessous est
          peut-être incomplète — attendez que la base de données soit de nouveau disponible
          avant de lancer une génération, pour pouvoir voir ce qui existe déjà.
        </p>
      )}

      <GenerateRosterForm eventId={eventId} eventSlug={eventSlug} />

      <h2 className="mb-4 text-xl">
        {unavailable
          ? 'Demi-journées'
          : `${sessions.length} demi-journée${sessions.length > 1 ? 's' : ''}`}
      </h2>

      {sessions.length === 0 && !unavailable && (
        <p className="text-secondaire">Aucune demi-journée pour le moment.</p>
      )}

      {sessions.length > 0 && (
        <>
          <BulkSettingsForm eventId={eventId} eventSlug={eventSlug} selectedIds={selectedIds} />

          <div className="mb-4 flex gap-4">
            <button
              type="button"
              onClick={() => setExcluded(new Set())}
              className="label-caps text-foret underline"
            >
              Tout cocher
            </button>
            <button
              type="button"
              onClick={() => setExcluded(new Set(sessions.map((s) => s.id)))}
              className="label-caps text-foret underline"
            >
              Tout décocher
            </button>
          </div>
        </>
      )}

      <ul className="space-y-4">
        {sessions.map((session) => (
          <SessionCard
            key={session.id}
            session={session}
            eventId={eventId}
            eventSlug={eventSlug}
            members={members}
            checked={!excluded.has(session.id)}
            onToggle={() => toggle(session.id)}
            // Deliberately not `?? []`: that would collapse an explicit
            // null (the fetch failed) into the same empty array as a
            // session that was never fetched at all, reintroducing the
            // exact conflation this fix removes. Only a genuinely absent
            // key — a session that needed no registrant fetch — falls back
            // to [].
            registrants={session.id in registrants ? registrants[session.id] : []}
          />
        ))}
      </ul>
    </>
  )
}
