import 'server-only'
import AdminAccessEmail from '@/emails/admin-access'
import InviteEmail from '@/emails/invite'
import InviteRequestEmail from '@/emails/invite-request'
import SignInEmail from '@/emails/sign-in'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

export function signInEmail(to: string, code: string): EmailMessage {
  return { to, subject: 'Il tuo codice di accesso a T-Board', template: <SignInEmail code={code} /> }
}

export function inviteEmail(to: string, url: string, expiresAt: Date, inviter?: string): EmailMessage {
  return {
    to,
    subject: 'Il tuo invito a T-Board',
    template: <InviteEmail url={url} expires={formatDate(expiresAt, 'dayTime')} inviter={inviter} />,
  }
}

export function inviteRequestNotice(to: string, request: { email: string; name: string | null; note: string | null }, url: string): EmailMessage {
  return { to, subject: 'Nuova richiesta di invito', template: <InviteRequestEmail {...request} url={url} /> }
}

export function adminAccessEmail(to: string, url: string, expiresAt: Date): EmailMessage {
  return { to, subject: 'Accesso amministratore a T-Board', template: <AdminAccessEmail url={url} expires={formatDate(expiresAt, 'dayTime')} /> }
}
