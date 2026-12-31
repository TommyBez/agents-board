import 'server-only'
import InvitationEmail from '@/emails/invitation'
import SpaceReminder from '@/emails/space-reminder'
import { fullName } from '@/lib/accounts/profile'
import type { PersonName } from '@/lib/accounts/profile'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

import type { Side } from './identity'
import { SIDE_NAME, spaceTitle } from './model'
import type { Space } from './model'

export const reminderEmail = (to: string, url: string): EmailMessage => ({
  to,
  subject: 'A reminder from T-Board',
  template: <SpaceReminder url={url} />,
})

interface InvitationContents {
  inviter: PersonName
  space: Pick<Space, 'id' | 'name' | 'purpose'>
  side: Side
  url: string
  expiresAt: Date
}

export const invitationEmail = (to: string, { inviter, space, side, url, expiresAt }: InvitationContents): EmailMessage => ({
  to,
  subject: `${inviter.firstName} invites you to ${spaceTitle(space)} on T-Board`,
  template: (
    <InvitationEmail
      inviter={fullName(inviter.firstName, inviter.lastName)}
      space={spaceTitle(space)}
      side={SIDE_NAME[side]}
      purpose={space.purpose}
      url={url}
      expires={formatDate(expiresAt, 'dayTime')}
    />
  ),
})
