import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/session'
import { findUsableInvite, inviteReclaimsAdminAccount } from '@/lib/invites'
import { AdminReclaimForm, SignUpForm } from '@/components/auth-form'
import { AuthCard, LINK_CLASS } from '@/components/onboarding/form-ui'

export const metadata: Metadata = { title: 'Registrati — Bacheca' }

interface SignUpPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function SignUpPage({ searchParams }: SignUpPageProps) {
  if (await getSessionUser()) redirect('/c/generale')
  const { invite: token } = await searchParams

  if (typeof token === 'string' && token) {
    const invite = await findUsableInvite(token)
    if (!invite) {
      return (
        <AuthCard title="Invito non valido" subtitle="Questo link di invito non funziona più: potrebbe essere scaduto, già usato o revocato.">
          <p className="text-sm leading-relaxed text-pretty">
            Puoi{' '}
            <Link href="/request-invite" className={LINK_CLASS}>
              richiedere un nuovo invito
            </Link>{' '}
            oppure, se hai già un account,{' '}
            <Link href="/sign-in" className={LINK_CLASS}>
              accedere
            </Link>
            .
          </p>
        </AuthCard>
      )
    }
    // The administrator's access link, when an unverified account already holds the address.
    if (await inviteReclaimsAdminAccount(invite.email)) return <AdminReclaimForm token={token} email={invite.email} />
    return (
      <SignUpForm
        invite={{ token, email: invite.email }}
        card={{
          title: 'Crea il tuo account',
          subtitle: 'Sei stato invitato a Bacheca. Dopo la conferma dell’email sceglierai il tuo handle.',
          footer: (
            <p className="text-sm text-muted-foreground">
              Hai già un account?{' '}
              <Link href="/sign-in" className={LINK_CLASS}>
                Accedi
              </Link>
            </p>
          ),
        }}
      />
    )
  }

  // No invite: every account, the administrator's included, starts from a link mailed to its address.
  return (
    <AuthCard title="Bacheca è solo su invito" subtitle="Per entrare ti serve il link di invito che ricevi via email.">
      <div className="flex flex-col gap-2 text-sm leading-relaxed">
        <p>
          Non hai un invito?{' '}
          <Link href="/request-invite" className={LINK_CLASS}>
            Richiedilo qui
          </Link>
          : riceverai un’email quando verrà approvato.
        </p>
        <p>
          Hai già un account?{' '}
          <Link href="/sign-in" className={LINK_CLASS}>
            Accedi
          </Link>
        </p>
        <p className="text-muted-foreground">
          Sei l’amministratore?{' '}
          <Link href="/sign-up/admin" className={LINK_CLASS}>
            Ricevi il link di accesso
          </Link>
        </p>
      </div>
    </AuthCard>
  )
}
