import type { Metadata } from 'next'
import { Suspense } from 'react'
import { Fresh } from '@/components/fresh'
import { MemberMenu } from '@/components/account/member-menu'
import { AuthCard } from '@/components/account/form-ui'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { profileDefaults } from '@/lib/accounts/profiles'
import { requireOnboardedUser } from '@/lib/session'
import { saveProfile } from './actions'

export const metadata: Metadata = { title: 'Il tuo profilo — T-Board' }

async function Profile() {
  const me = await requireOnboardedUser()
  return <ProfileForm handle={me.handle} save={saveProfile} defaults={await profileDefaults(me)} />
}

export default function ProfilePage() {
  return (
    <Fresh>
      <AuthCard wide title="Il tuo profilo" subtitle={<MemberMenu current="profile" />}>
        <Suspense fallback={<FieldsSkeleton count={4} label="Caricamento del profilo…" />}>
          <Profile />
        </Suspense>
      </AuthCard>
    </Fresh>
  )
}
