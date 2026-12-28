import type { Metadata } from 'next'
import { Suspense } from 'react'

import { AuthCard } from '@/components/account/form-ui'
import { MemberMenu } from '@/components/account/member-menu'
import { FieldsSkeleton } from '@/components/account/skeletons'
import { ProfileForm } from '@/components/onboarding/profile-form'
import { ActionForm } from '@/components/ui/action-form'
import { readProfile } from '@/lib/accounts/profiles'
import { db } from '@/lib/db'
import { requireOnboardedUser } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import { setEmailReminders } from '@/lib/spaces/actions'
import { REMINDER_DELAY_HOURS } from '@/lib/spaces/limits'
import { spaceTitle } from '@/lib/spaces/model'
import { remindersAvailable } from '@/lib/spaces/reminders'

import { saveProfile } from './actions'

export const metadata: Metadata = { title: 'Il tuo profilo — T-Board' }

const Profile = async () => {
  const me = await requireOnboardedUser()
  const [fields, spaces] = await Promise.all([readProfile(me.userId), remindersAvailable() ? openSpaces(db, me.userId) : []])
  return (
    <>
      <ProfileForm handle={me.handle} save={saveProfile} fields={fields} />
      {spaces.length > 0 && (
        <section className="space-y-3 border-t pt-5">
          <h2 className="font-semibold">Promemoria email</h2>
          <p className="text-muted-foreground text-sm">
            Un avviso dopo {REMINDER_DELAY_HOURS} ore, quando un task o una risposta aspetta te.
          </p>
          {spaces.map((space) => (
            <ActionForm
              key={space.id}
              action={setEmailReminders.bind(null, { space: space.path, enabled: !space.reminders })}
              className="flex items-center justify-between gap-3"
            >
              <span className="min-w-0 text-sm wrap-anywhere">{spaceTitle(space)}</span>
              <button
                type="submit"
                className="button small"
                aria-pressed={space.reminders}
                aria-label={`Promemoria per ${spaceTitle(space)}`}
              >
                {space.reminders ? 'Disattiva' : 'Attiva'}
              </button>
            </ActionForm>
          ))}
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
