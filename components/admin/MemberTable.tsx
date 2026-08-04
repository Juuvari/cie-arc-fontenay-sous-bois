'use client'

import { useEffect, useState, useTransition } from 'react'
import type { MemberRow } from '@/lib/members'
import { setRole, setTitles, suspend, reinstate, deleteMember } from '@/app/admin/membres/actions'
import { createBrowserClient } from '@/lib/supabase/client'
import { BUREAU_ROLES, TITRES, bureauRoleLabel, titreLabel } from '@/lib/club-titles'

const ROLE_LABELS: Record<MemberRow['role'], string> = {
  member: 'membre',
  author: 'auteur',
  admin: 'administrateur',
}

const STATUS_LABELS: Record<Exclude<MemberRow['status'], 'pending'>, string> = {
  approved: 'actif',
  suspended: 'suspendu',
}

/**
 * The full list of non-pending members, as one table. Kept as a single
 * component (rather than one row-component per member) for the same
 * reason as PendingRequestCard: its own status/error message must survive
 * a revalidation-triggered re-render of the `members` prop, and the
 * simplest way to guarantee that is for the component holding the message
 * to never be the thing that gets removed from the tree.
 */
export function MemberTable({ members }: { members: MemberRow[] }) {
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)

  // Read from the browser's own session (anon key, client-side only) —
  // this is not an authorisation check, only which row's confirmation
  // copy to render in the first person. An admin deleting their own
  // account is allowed (someone leaving the club should not need another
  // admin), but the confirmation must say so plainly rather than reading
  // as if it were about a third person.
  useEffect(() => {
    let cancelled = false
    createBrowserClient()
      .auth.getUser()
      .then(({ data }) => {
        if (!cancelled) setCurrentUserId(data.user?.id ?? null)
      })
    return () => {
      cancelled = true
    }
  }, [])

  function run(action: () => Promise<{ error: string } | void>) {
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await action()
      if (result?.error) setError(result.error)
    })
  }

  function handleDelete(member: MemberRow) {
    setConfirmingId(null)
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await deleteMember(member.id)
      if (result?.error) setError(result.error)
      else setStatus(`${member.displayName} a été supprimé.`)
    })
  }

  if (members.length === 0) {
    return <p className="text-secondaire">Aucun membre pour le moment.</p>
  }

  return (
    <div className="flex flex-col gap-4">
      {error && (
        <p role="alert" className="text-sm text-alerte">
          {error}
        </p>
      )}
      {status && (
        <p role="status" className="text-sm text-sauge">
          {status}
        </p>
      )}

      <table className="w-full text-left text-sm">
        <thead>
          <tr className="label-caps border-b border-foret/15 text-foret">
            <th scope="col" className="py-2 pr-4">Nom</th>
            <th scope="col" className="py-2 pr-4">E-mail</th>
            <th scope="col" className="py-2 pr-4">Rôle</th>
            <th scope="col" className="py-2 pr-4">Fonction</th>
            <th scope="col" className="py-2 pr-4">Titre</th>
            <th scope="col" className="py-2 pr-4">Statut</th>
            <th scope="col" className="py-2">Actions</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-foret/10">
          {members.map((member) => (
            <tr key={member.id}>
              <td className="py-3 pr-4 font-serif text-foret">{member.displayName}</td>
              <td className="py-3 pr-4 text-secondaire">{member.email}</td>
              <td className="py-3 pr-4">
                <select
                  aria-label={`Rôle de ${member.displayName}`}
                  defaultValue={member.role}
                  disabled={isPending}
                  onChange={(event) => run(() => setRole(member.id, event.target.value))}
                  className="rounded-sm border border-foret/25 px-2 py-1"
                >
                  <option value="member">Membre</option>
                  <option value="author">Auteur</option>
                  <option value="admin">Administrateur</option>
                </select>
                {/* The literal role, in French, lowercase: proof (after a
                    reload) of what the database actually holds, separate
                    from the <select>'s own uncommitted UI state. */}
                <p className="mt-1 text-xs text-secondaire">
                  actuellement {ROLE_LABELS[member.role]}
                </p>
              </td>
              <td className="py-3 pr-4">
                <select
                  aria-label={`Fonction de ${member.displayName}`}
                  defaultValue={member.bureauRole ?? ''}
                  disabled={isPending}
                  onChange={(event) =>
                    run(() =>
                      setTitles(
                        member.id,
                        event.target.value === '' ? null : event.target.value,
                        member.titre,
                      ),
                    )
                  }
                  className="rounded-sm border border-foret/25 px-2 py-1"
                >
                  <option value="">Aucune</option>
                  {BUREAU_ROLES.map((slug) => (
                    <option key={slug} value={slug}>
                      {bureauRoleLabel(slug)}
                    </option>
                  ))}
                </select>
                {/* Same rationale as the role select's line below: the
                    committed value from the server, not the <select>'s own
                    uncommitted UI state — and the only DOM text that changes
                    once set_member_titles has actually run, since the
                    option list itself always contains every label. */}
                <p className="mt-1 text-xs text-secondaire">
                  actuellement {bureauRoleLabel(member.bureauRole) ?? 'aucune'}
                </p>
              </td>
              <td className="py-3 pr-4">
                <select
                  aria-label={`Titre de ${member.displayName}`}
                  defaultValue={member.titre ?? ''}
                  disabled={isPending}
                  onChange={(event) =>
                    run(() =>
                      setTitles(
                        member.id,
                        member.bureauRole,
                        event.target.value === '' ? null : event.target.value,
                      ),
                    )
                  }
                  className="rounded-sm border border-foret/25 px-2 py-1"
                >
                  <option value="">Aucun</option>
                  {TITRES.map((slug) => (
                    <option key={slug} value={slug}>
                      {titreLabel(slug)}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-secondaire">
                  actuellement {titreLabel(member.titre) ?? 'aucun'}
                </p>
              </td>
              <td className="py-3 pr-4 text-secondaire">
                {member.status === 'pending' ? 'en attente' : STATUS_LABELS[member.status]}
              </td>
              <td className="py-3">
                <div className="flex flex-wrap items-center gap-2">
                  {member.status === 'approved' && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => suspend(member.id))}
                      className="label-caps rounded-sm border border-foret/25 px-3 py-1 text-foret disabled:opacity-60"
                    >
                      Suspendre
                    </button>
                  )}
                  {member.status === 'suspended' && (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => run(() => reinstate(member.id))}
                      className="label-caps rounded-sm border border-foret/25 px-3 py-1 text-foret disabled:opacity-60"
                    >
                      Réintégrer
                    </button>
                  )}

                  {confirmingId === member.id ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-corps">
                        {member.id === currentUserId
                          ? "Supprimer définitivement votre propre compte ? Les articles que vous avez écrits seront conservés mais perdront leur signature."
                          : `Supprimer définitivement le compte de ${member.displayName} ? Les articles qu'il ou elle a écrits seront conservés mais perdront leur signature.`}
                      </span>
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => handleDelete(member)}
                        className="label-caps rounded-sm border border-alerte px-3 py-1 text-alerte disabled:opacity-60"
                      >
                        Confirmer
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmingId(null)}
                        className="label-caps rounded-sm border border-foret/25 px-3 py-1 text-foret"
                      >
                        Annuler
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isPending}
                      onClick={() => setConfirmingId(member.id)}
                      className="label-caps rounded-sm border border-alerte px-3 py-1 text-alerte disabled:opacity-60"
                    >
                      Supprimer définitivement
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
