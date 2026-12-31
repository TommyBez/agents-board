import 'server-only'
import AdminAccessEmail from '@/emails/admin-access'
import InviteRequestEmail from '@/emails/invite-request'
import SignInEmail from '@/emails/sign-in'
import { formatDate } from '@/lib/dates'
import type { EmailMessage } from '@/lib/email'

export const signInEmail = (to: string, code: string): EmailMessage => ({
  to,
  subject: 'Your sign-in code for T-Board',
  template: <SignInEmail code={code} />,
})

export const inviteRequestNotice = (
  to: string,
  request: { email: string; name: string | null; note: string | null },
  url: string
): EmailMessage => ({ to, subject: 'New invitation request', template: <InviteRequestEmail {...request} url={url} /> })

export const adminAccessEmail = (to: string, url: string, expiresAt: Date): EmailMessage => ({
  to,
  subject: 'Admin access to T-Board',
  template: <AdminAccessEmail url={url} expires={formatDate(expiresAt, 'dayTime')} />,
})
