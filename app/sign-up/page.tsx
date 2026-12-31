import type { Metadata } from 'next'
import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Suspense } from 'react'

import { AuthCard, LINK_CLASS } from '@/components/account/form-ui'
import { AuthCardSkeleton } from '@/components/account/skeletons'
import { nextStep } from '@/lib/accounts/entry'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { getSessionUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Sign up — T-Board' }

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
    <AuthCard title="T-Board is invite only">
      <div className="flex flex-col gap-2 text-sm leading-relaxed">
        <p>
          Don’t have an invitation?{' '}
          <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
            Request one here
          </Link>
          . We’ll email you once it is approved.
        </p>
        <p>
          Already have an account?{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Sign in
          </Link>
        </p>
        <p className="text-muted-foreground">
          Are you the admin?{' '}
          <Link href={ACCOUNT_PATHS.adminAccess} className={LINK_CLASS}>
            Get the sign-in link
          </Link>
        </p>
      </div>
    </AuthCard>
  )
}
