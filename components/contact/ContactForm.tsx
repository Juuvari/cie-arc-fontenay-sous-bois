'use client'

import { useActionState } from 'react'
import { submitContact } from '@/app/(public)/contacts/actions'

type FormState = { error?: string; sent?: boolean }

export function ContactForm() {
  const [state, formAction, pending] = useActionState<FormState, FormData>(
    async (_prev, formData) => {
      const result = await submitContact(formData)
      return result ?? {}
    },
    {},
  )

  return (
    <form action={formAction} className="flex max-w-xl flex-col gap-5">
      {/* Honeypot: hidden from sighted and keyboard users, but present in
          the DOM for automated form-fillers. Left blank by a human. */}
      <div className="h-0 w-0 overflow-hidden" aria-hidden="true">
        <label htmlFor="site">Ne pas remplir ce champ</label>
        <input
          type="text"
          id="site"
          name="site"
          tabIndex={-1}
          autoComplete="off"
        />
      </div>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Nom</span>
        <input
          name="name"
          type="text"
          required
          className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="label-caps text-foret">Adresse e-mail</span>
        <input
          name="email"
          type="email"
          required
          className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
        />
      </label>

      <div className="flex flex-col gap-1">
        <label className="label-caps text-foret" htmlFor="message">
          Message
        </label>
        <textarea
          id="message"
          name="message"
          required
          rows={6}
          aria-describedby="message-help"
          className="rounded-sm border border-foret/25 bg-parchemin px-3 py-2 text-corps"
        />
        <span id="message-help" className="text-xs text-secondaire">
          Dites-nous ce qui vous amène : inscription, essai, question sur les
          créneaux…
        </span>
      </div>

      {state.error && (
        <p role="alert" className="text-sm text-alerte">
          {state.error}
        </p>
      )}
      {state.sent && (
        <p role="status" className="text-sm text-foret">
          Message envoyé. Nous vous répondrons dès que possible.
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="label-caps self-start rounded-sm bg-foret px-6 py-3 font-semibold text-parchemin disabled:opacity-60"
      >
        {pending ? 'Envoi…' : 'Envoyer'}
      </button>
    </form>
  )
}
