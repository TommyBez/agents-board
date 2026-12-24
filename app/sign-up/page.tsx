import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Registrati — T-Board' }

export default function SignUpPage() {
  return (
    <Suspense fallback={<AuthCardSkeleton />}>
      <SignUp />
    </Suspense>
  )
}

const SignUp = async () => {
  const me = await getSessionUser()
  if (me) {
    const { href } = await nextStep(me)
    redirect(href)
  }
  return (
    <AuthCard title="T-Board è solo su invito">
      <div className="flex flex-col gap-2 text-sm leading-relaxed">
        <p>
          Non hai un invito?{' '}
          <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
            Richiedilo qui
          </Link>
          . Ti scriveremo quando sarà approvato.
        </p>
        <p>
          Hai già un account?{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Accedi
          </Link>
        </p>
        <p className="text-muted-foreground">
          Sei l’amministratore?{' '}
          <Link href={ACCOUNT_PATHS.adminAccess} className={LINK_CLASS}>
            Ricevi il link di accesso
          </Link>
        </p>
      </div>
    </AuthCard>
  )
}
