import 'server-only'
import SpaceInviteEmail, { type SpaceInviteProps } from '@/emails/space-invite'
import SpaceReminder from '@/emails/space-reminder'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

export function reminderEmail(to: string, url: string): EmailMessage {
  return { to, subject: 'Un promemoria da T-Board', template: <SpaceReminder url={url} /> }
}

export function spaceInviteEmail(to: string, { expiresAt, ...props }: Omit<SpaceInviteProps, 'expires'> & { expiresAt: Date }): EmailMessage {
  return {
    to,
    subject: 'Un invito a collaborare su T-Board',
    template: <SpaceInviteEmail {...props} expires={formatDate(expiresAt, 'dayTime')} />,
  }
}
