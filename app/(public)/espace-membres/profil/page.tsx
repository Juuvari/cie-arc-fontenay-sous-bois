import Link from 'next/link'
import { createServerClient } from '@/lib/supabase/server'
import { bureauRoleLabel, titreLabel } from '@/lib/club-titles'
import { ProfileForm } from './ProfileForm'

export const metadata = { title: 'Mon profil' }

export default async function ProfilePage() {
  const supabase = await createServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  // The layout has already turned away anyone without a session; this is
  // for the type, not for the gate.
  if (!user) return null

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, phone, phone_public, email_public, bureau_role, titre')
    .eq('id', user.id)
    .maybeSingle()

  // A Google-only account has no password identity, so offering a password
  // change would be a button that cannot work.
  const hasPassword = (user.identities ?? []).some((i) => i.provider === 'email')

  return (
    <div className="mx-auto max-w-lg py-8">
      <h1 className="mb-8 text-3xl">Mon profil</h1>

      <ProfileForm
        displayName={profile?.display_name ?? ''}
        phone={profile?.phone ?? ''}
        phonePublic={profile?.phone_public ?? false}
        emailPublic={profile?.email_public ?? true}
      />

      <dl className="mt-10 flex flex-col gap-4 border-t border-foret/15 pt-8 text-sm">
        <div>
          <dt className="label-caps text-foret">Adresse e-mail</dt>
          <dd className="text-secondaire">{user.email}</dd>
          <dd className="mt-1 text-xs text-secondaire">
            Pour changer d&apos;adresse, contactez un administrateur de la
            compagnie.
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Fonction au bureau</dt>
          <dd className="text-secondaire">
            {bureauRoleLabel(profile?.bureau_role ?? null) ?? 'Aucune'}
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Titre</dt>
          <dd className="text-secondaire">
            {titreLabel(profile?.titre ?? null) ?? 'Aucun'}
          </dd>
        </div>

        <div>
          <dt className="label-caps text-foret">Mot de passe</dt>
          <dd className="text-secondaire">
            {hasPassword ? (
              <Link href="/mot-de-passe/reinitialisation" className="hover:text-sauge">
                Changer mon mot de passe
              </Link>
            ) : (
              'Vous vous connectez avec Google.'
            )}
          </dd>
        </div>
      </dl>
    </div>
  )
}
