import type { Metadata } from 'next'
import { Suspense } from 'react'

import { MemberMenu } from '@/components/account/account-menu'
import { AuthCard } from '@/components/account/form-ui'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { readProfile } from '@/lib/accounts/profiles'
import { requireOnboardedUser } from '@/lib/session'

export const metadata: Metadata = { title: 'Il tuo profilo — T-Board' }

const Profile = async () => {
  const me = await requireOnboardedUser()
  return <ProfileForm handle={me.handle} fields={await readProfile(me.userId)} />
}

export default function ProfilePage() {
  return (
    <AuthCard wide title="Il tuo profilo" subtitle={<MemberMenu current="profile" />}>
      <Suspense fallback={<FieldsSkeleton count={4} label="Caricamento del profilo…" />}>
        <Profile />
      </Suspense>
    </AuthCard>
  )
}
