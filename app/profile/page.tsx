import type { Metadata } from 'next'
import { eq } from 'drizzle-orm'
import { db } from '@/lib/db'
import { profile } from '@/lib/db/schema'
import { requireOnboardedUser } from '@/lib/session'
import { AuthCard } from '@/components/onboarding/form-ui'
import { AccountMenu } from '@/components/onboarding/account-menu'
import { ProfileForm } from '@/components/onboarding/profile-form'

export const metadata: Metadata = { title: 'Il tuo profilo — Bacheca' }

export default async function ProfilePage() {
  const me = await requireOnboardedUser()
  const [row] = await db.select({ bio: profile.bio, links: profile.links }).from(profile).where(eq(profile.userId, me.userId)).limit(1)

  return (
    <AuthCard wide title="Il tuo profilo" subtitle={<AccountMenu isAdmin={me.isAdmin} current="profile" />}>
      <ProfileForm
        mode="profile"
        handle={me.handle}
        defaults={{ firstName: me.firstName ?? '', lastName: me.lastName ?? '', bio: row?.bio ?? '', links: row?.links ?? [] }}
      />
    </AuthCard>
  )
}
