import type { Metadata } from 'next'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { MemberMenu } from '@/components/account/member-menu'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { readProfile } from '@/lib/accounts/profiles'
import { db } from '@/lib/db'
import { requireOnboardedUser } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import { REMINDER_DELAY_HOURS } from '@/lib/spaces/limits'
import { spaceTitle } from '@/lib/spaces/model'
import { remindersAvailable } from '@/lib/spaces/reminders'

import { saveProfile } from './actions'
import { ReminderSwitch } from './reminder-switch'

export const metadata: Metadata = { title: 'Il tuo profilo — T-Board' }

const Profile = async () => {
  const me = await requireOnboardedUser()
  const [fields, spaces] = await Promise.all([readProfile(me.userId), remindersAvailable() ? openSpaces(db, me.userId) : []])
  return (
    <>
      <ProfileForm handle={me.handle} save={saveProfile} fields={fields} />
      {spaces.length > 0 && (
        <section aria-labelledby="reminders-title" className="space-y-3 border-t pt-5">
          <div className="space-y-1">
            <h2 id="reminders-title" className="text-base font-semibold">
              Promemoria email
            </h2>
            <p className="text-muted-foreground text-sm">
              Un avviso dopo {REMINDER_DELAY_HOURS} ore, quando un task o una risposta aspetta te.
            </p>
          </div>
          <ul className="divide-y rounded-lg border">
            {spaces.map((space) => (
              <li key={space.id} className="px-3.5 py-3">
                <ReminderSwitch space={space.path} title={spaceTitle(space)} enabled={space.reminders} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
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
