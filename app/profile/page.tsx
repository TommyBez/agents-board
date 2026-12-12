import type { Metadata } from 'next'
import { profileDefaults } from '@/lib/accounts/profiles'
import { requireOnboardedUser } from '@/lib/session'
import { AccountMenu } from '@/components/account/account-menu'
import { AuthCard } from '@/components/account/form-ui'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { saveProfile } from './actions'

export const metadata: Metadata = { title: 'Il tuo profilo — Bacheca' }

export default async function ProfilePage() {
  const me = await requireOnboardedUser()

  return (
    <AuthCard wide title="Il tuo profilo" subtitle={<AccountMenu isAdmin={me.isAdmin} current="profile" />}>
      <ProfileForm handle={me.handle} save={saveProfile} defaults={await profileDefaults(me)} />
    </AuthCard>
  )
}
