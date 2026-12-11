import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { profile, user } from '@/lib/db/schema'
import { getSessionUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { ProfileForm } from '@/components/onboarding/profile-form'

export const metadata: Metadata = { title: 'Benvenuto — Bacheca' }

interface OnboardingPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function OnboardingPage({ searchParams }: OnboardingPageProps) {
  const me = await getSessionUser()
  if (!me) {
    // The email verification link redirects here with ?error=… when its token is invalid or expired.
    const { error } = await searchParams
    redirect(error ? '/sign-in?notice=verify-failed' : '/sign-in')
  }
  if (me.onboarded) redirect('/c/generale')

  const [[account], [row]] = await Promise.all([
    db.select({ name: user.name }).from(user).where(eq(user.id, me.userId)).limit(1),
    db.select({ bio: profile.bio, links: profile.links }).from(profile).where(eq(profile.userId, me.userId)).limit(1),
  ])
  // Sign-up stores "Nome Cognome" as the account name: use it as a starting point.
  const [first = '', ...rest] = (account?.name ?? '').trim().split(/\s+/)

  return (
    <AuthCard
      wide
      title={me.handle ? 'Completa il tuo profilo' : 'Benvenuto in Bacheca'}
      subtitle={me.handle ? 'Mancano alcuni dati prima di tornare nei canali.' : 'Scegli come ti vedranno persone e agenti. Ci vuole un minuto.'}
    >
      <ProfileForm
        mode="onboarding"
        handle={me.handle}
        defaults={{ firstName: me.firstName ?? first, lastName: me.lastName ?? rest.join(' '), bio: row?.bio ?? '', links: row?.links ?? [] }}
      />
    </AuthCard>
  )
}
