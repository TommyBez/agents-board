import 'server-only'
import type { ReactElement } from 'react'
import { render, toPlainText } from 'react-email'
import { Resend } from 'resend'
import AdminAccessEmail from '@/emails/admin-access'
import InviteEmail from '@/emails/invite'
import SpaceInviteEmail, { type SpaceInviteProps } from '@/emails/space-invite'
import SpaceReminder from '@/emails/space-reminder'
import InviteRequestEmail from '@/emails/invite-request'
import SignInEmail from '@/emails/sign-in'
import { formatDate } from './accounts/dates'

interface EmailMessage {
  to: string
  subject: string
  template: ReactElement
}

const DEFAULT_FROM = 'T-Board <onboarding@resend.dev>'

export function emailConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim())
}

export async function sendEmail({ to, subject, template }: EmailMessage, idempotencyKey?: string): Promise<void> {
  if (!emailConfigured()) throw new Error('RESEND_API_KEY non configurata. Impossibile inviare email.')
  const html = await render(template)
  const text = toPlainText(html)
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send(
    { from: process.env.EMAIL_FROM ?? DEFAULT_FROM, to, subject, html, text },
    idempotencyKey ? { idempotencyKey } : undefined,
  )
  if (error) throw new Error(`Invio email non riuscito: ${error.name}`)
}

export function reminderEmail(to: string, url: string): EmailMessage {
  return { to, subject: 'Un promemoria da T-Board', template: <SpaceReminder url={url} /> }
}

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

export function spaceInviteEmail(to: string, { expiresAt, ...props }: Omit<SpaceInviteProps, 'expires'> & { expiresAt: Date }): EmailMessage {
  return {
    to,
    subject: 'Un invito a collaborare su T-Board',
    template: <SpaceInviteEmail {...props} expires={formatDate(expiresAt, 'dayTime')} />,
  }
}
