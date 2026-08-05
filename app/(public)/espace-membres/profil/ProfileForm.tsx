'use client'

import { useActionState } from 'react'
import { updateProfile } from './actions'

const initialState: { error?: string; saved?: true } = {}

export function ProfileForm({
  displayName,
  phone,
  phonePublic,
  emailPublic,
}: {
  displayName: string
  phone: string
  phonePublic: boolean
  emailPublic: boolean
}) {
  const [state, formAction, pending] = useActionState<typeof initialState, FormData>(
    async (_prev, formData) => (await updateProfile(formData)) ?? {},
    initialState,
  )

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Nom affiché</span>
        <input
          name="displayName"
          defaultValue={displayName}
          required
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Téléphone</span>
        <input
          name="phone"
          type="tel"
          defaultValue={phone}
          autoComplete="tel"
          className="rounded-sm border border-foret/25 px-3 py-2"
        />
      </label>

      {/*
        The audience is named in the label. "Visible" on its own reads as
        "visible on the internet", and on that reading a member would be
        consenting to publish their phone number to the world.
      */}
      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="emailPublic" defaultChecked={emailPublic} className="mt-1" />
        <span>Afficher mon e-mail aux membres de la compagnie</span>
      </label>

      <label className="flex items-start gap-3 text-sm">
        <input type="checkbox" name="phonePublic" defaultChecked={phonePublic} className="mt-1" />
        <span>Afficher mon téléphone aux membres de la compagnie</span>
      </label>

      <p className="text-xs text-secondaire">
        Ces informations ne sont jamais visibles par les visiteurs du site.
        Seuls les membres dont le compte a été validé y ont accès.
      </p>

      {state.error && (
        <p role="alert" className="text-sm text-alerte">
          {state.error}
        </p>
      )}
      {state.saved && (
        <p role="status" className="text-sm text-sauge">
          Vos informations ont été enregistrées.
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
  )
}
