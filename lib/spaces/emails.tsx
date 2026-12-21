import 'server-only'
import SpaceInviteEmail from '@/emails/space-invite'
import type { SpaceInviteProps } from '@/emails/space-invite'
import SpaceReminder from '@/emails/space-reminder'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

export const reminderEmail = (to: string, url: string): EmailMessage => ({
  to,
  subject: 'Un promemoria da T-Board',
  template: <SpaceReminder url={url} />,
})

export const spaceInviteEmail = (
  to: string,
  { expiresAt, ...props }: Omit<SpaceInviteProps, 'expires'> & { expiresAt: Date }
): EmailMessage => ({
  to,
  subject: 'Un invito a collaborare su T-Board',
  template: <SpaceInviteEmail {...props} expires={formatDate(expiresAt, 'dayTime')} />,
})
