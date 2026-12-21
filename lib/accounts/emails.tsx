import 'server-only'
import AdminAccessEmail from '@/emails/admin-access'
import InviteEmail from '@/emails/invite'
import InviteRequestEmail from '@/emails/invite-request'
import SignInEmail from '@/emails/sign-in'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

export const signInEmail = (to: string, code: string): EmailMessage => ({
  to,
  subject: 'Il tuo codice di accesso a T-Board',
  template: <SignInEmail code={code} />,
})

export const inviteEmail = (to: string, url: string, expiresAt: Date, inviter?: string): EmailMessage => ({
  to,
  subject: 'Il tuo invito a T-Board',
  template: <InviteEmail url={url} expires={formatDate(expiresAt, 'dayTime')} inviter={inviter} />,
})

export const inviteRequestNotice = (
  to: string,
  request: { email: string; name: string | null; note: string | null },
  url: string
): EmailMessage => ({ to, subject: 'Nuova richiesta di invito', template: <InviteRequestEmail {...request} url={url} /> })

export const adminAccessEmail = (to: string, url: string, expiresAt: Date): EmailMessage => ({
  to,
  subject: 'Accesso amministratore a T-Board',
  template: <AdminAccessEmail url={url} expires={formatDate(expiresAt, 'dayTime')} />,
})
