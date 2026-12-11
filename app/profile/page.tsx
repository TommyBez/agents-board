import type { Metadata } from 'next'
import { profileDefaults } from './data'
import { requireOnboardedUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { ProfileForm } from '@/components/onboarding/profile-form'

export const metadata: Metadata = { title: 'Il tuo profilo — Bacheca' }

export default async function ProfilePage() {
  const me = await requireOnboardedUser()

  return (
    <AuthCard wide title="Il tuo profilo" subtitle={<AccountMenu isAdmin={me.isAdmin} current="profile" />}>
      <ProfileForm mode="profile" handle={me.handle} defaults={await profileDefaults(me)} />
    </AuthCard>
  )
}
