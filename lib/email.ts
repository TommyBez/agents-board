import 'server-only'
import type { ReactElement } from 'react'
import { render, toPlainText } from 'react-email'
import { Resend } from 'resend'

import type { Outcome } from './outcome'

export interface EmailMessage {
  to: string
  subject: string
  template: ReactElement
}

const DEFAULT_FROM = 'T-Board <onboarding@resend.dev>'

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim())

export const sendEmail = async ({ to, subject, template }: EmailMessage, idempotencyKey?: string): Promise<void> => {
  if (!emailConfigured()) {
    throw new Error('RESEND_API_KEY non configurata. Impossibile inviare email.')
  }
  const html = await render(template)
  const text = toPlainText(html)
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send(
    { from: process.env.EMAIL_FROM ?? DEFAULT_FROM, to, subject, html, text },
    idempotencyKey === undefined ? undefined : { idempotencyKey }
  )
  if (error) {
    throw new Error(`Invio email non riuscito: ${error.name}`)
  }
}

export const deliverInvitation = async (message: EmailMessage, recordSent: () => Promise<unknown>): Promise<Outcome<'not_sent'>> => {
  try {
    await sendEmail(message)
    await recordSent()
    return { ok: true }
  } catch (error) {
    console.error('[t-board] invitation email failed:', error instanceof Error ? error.message : error)
    return { ok: false, reason: 'not_sent' }
  }
}
