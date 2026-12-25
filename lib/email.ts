import 'server-only'
import { createElement } from 'react'
import type { FunctionComponent } from 'react'
import { render, toPlainText } from 'react-email'
import { Resend } from 'resend'

type EmailTemplate<Props> = FunctionComponent<Props> & { subject: string }

export const emailConfigured = () => Boolean(process.env.RESEND_API_KEY?.trim())

export const sendEmail = async <Props extends object>(
  to: string,
  template: EmailTemplate<Props>,
  props: Props,
  idempotencyKey?: string
): Promise<void> => {
  if (!emailConfigured()) {
    throw new Error('RESEND_API_KEY non configurata. Impossibile inviare email.')
  }
  const html = await render(createElement(template, props))
  const text = toPlainText(html)
  const resend = new Resend(process.env.RESEND_API_KEY)
  const from = process.env.EMAIL_FROM ?? 'T-Board <onboarding@resend.dev>'
  const { error } = await resend.emails.send({ from, to, subject: template.subject, html, text }, { idempotencyKey })
  if (error) {
    throw new Error(`Invio email non riuscito: ${error.name}`)
  }
}

export const deliverInvitation = async (sending: Promise<void>, recordSent: () => Promise<unknown>): Promise<boolean> => {
  try {
    await sending
    await recordSent()
    return true
  } catch (error) {
    console.error('[t-board] invitation email failed:', error instanceof Error ? error.message : error)
    return false
  }
}
