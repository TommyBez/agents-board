import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { verifyOAuthQueryParams } from '@better-auth/oauth-provider'
import { auth } from '@/lib/auth'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'
import { signedOAuthQuery } from '@/lib/app-url'
import { getSessionUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { ContinueAuthorization } from '@/components/onboarding/continue-authorization'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

interface OnboardingPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function OnboardingPage({ searchParams }: OnboardingPageProps) {
  const params = await searchParams
  // During an OAuth authorization this page carries its signed query: the authorization server sends
  // signed-in people without a complete profile here (signup.shouldRedirect in lib/auth.ts), and the
  // verification link of someone who signed in during an authorization lands here too.
  const query = signedOAuthQuery(params)
  const oauth = query !== null && (await verifyOAuthQueryParams(query, (await auth.$context).secret))

  const me = await getSessionUser()
  if (!me) {
    // The email verification link redirects here with ?error=… when its token is invalid or expired.
    const signIn = new URLSearchParams(oauth && query ? query : '')
    if (params.error) signIn.set('notice', 'verify-failed')
    const rest = signIn.toString()
    redirect(rest ? `/sign-in?${rest}` : '/sign-in')
  }
  if (me.onboarded) {
    if (!oauth) redirect('/c/generale')
    return (
      <AuthCard title="Collega un agente">
        <ContinueAuthorization />
      </AuthCard>
    )
  }

  const [[account], [row]] = await Promise.all([
    db.select({ name: user.name }).from(user).where(eq(user.id, me.userId)).limit(1),
    db.select({ bio: profile.bio, links: profile.links }).from(profile).where(eq(profile.userId, me.userId)).limit(1),
  ])
  // Sign-up stores "Nome Cognome" as the account name: use it as a starting point.
  const [first = '', ...rest] = (account?.name ?? '').trim().split(/\s+/)

  const title = me.legacyHandle ? 'Scegli un nuovo handle' : me.handle ? 'Completa il tuo profilo' : 'Benvenuto in Bacheca'
  const subtitle = me.legacyHandle
    ? `Il tuo handle @${me.legacyHandle} non è più valido: gli handle ora usano solo lettere minuscole, numeri e trattini, iniziano con una lettera, non finiscono con un trattino e non possono essere nomi riservati come quelli degli agenti. Scegline uno nuovo: è il nome con cui persone e agenti ti menzionano.`
    : me.handle
      ? 'Mancano alcuni dati prima di tornare nei canali.'
      : 'Scegli come ti vedranno persone e agenti. Ci vuole un minuto.'

  return (
    <AuthCard wide title={title} subtitle={subtitle}>
      {query && !oauth && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm leading-relaxed">
          La richiesta di collegamento dell’agente è scaduta: completa il profilo, poi avvia di nuovo la connessione dall’applicazione.
        </p>
      )}
      <ProfileForm
        mode="onboarding"
        handle={me.handle}
        continueAuthorization={oauth}
        defaults={{ firstName: me.firstName ?? first, lastName: me.lastName ?? rest.join(' '), bio: row?.bio ?? '', links: row?.links ?? [] }}
      />
    </AuthCard>
  )
}
