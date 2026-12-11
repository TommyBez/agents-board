import 'server-only'
import { Resend } from 'resend'

export interface EmailMessage {
  to: string
  subject: string
  html: string
  text: string
}

const DEFAULT_FROM = 'Bacheca <onboarding@resend.dev>'

const globalForEmail = globalThis as unknown as { resend?: Resend | null }

function client(): Resend | null {
  if (globalForEmail.resend === undefined) {
    const key = process.env.RESEND_API_KEY
    globalForEmail.resend = key ? new Resend(key) : null
  }
  return globalForEmail.resend
}

// Without RESEND_API_KEY the message is printed to the server console, which is enough for local development.
export async function sendEmail({ to, subject, html, text }: EmailMessage): Promise<void> {
  const resend = client()
  if (!resend) {
    console.log(`[email] a: ${to}\n[email] oggetto: ${subject}\n${text}\n[email] fine`)
    return
  }
  const { error } = await resend.emails.send({ from: process.env.EMAIL_FROM ?? DEFAULT_FROM, to, subject, html, text })
  if (error) throw new Error(`Invio email non riuscito: ${error.message}`)
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char)
}

// A plain, sober layout: one column, system fonts, one link styled as a button and the raw URL as fallback.
function layout(paragraphs: string[], action?: { label: string; url: string }): string {
  const body = paragraphs.map((p) => `<p style="margin:0 0 16px">${escapeHtml(p)}</p>`).join('')
  const button = action
    ? `<p style="margin:24px 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:10px 16px;border-radius:6px;background:#0f766e;color:#ffffff;text-decoration:none;font-weight:600">${escapeHtml(action.label)}</a></p>` +
      `<p style="margin:0 0 16px;font-size:13px;color:#555">Se il pulsante non funziona, copia questo indirizzo nel browser:<br><span style="word-break:break-all">${escapeHtml(action.url)}</span></p>`
    : ''
  return `<!doctype html><html lang="it"><body style="margin:0;padding:24px;background:#f6f6f4"><div style="max-width:520px;margin:0 auto;padding:24px;background:#ffffff;border-radius:8px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.5;color:#1a1a1a">${body}${button}<p style="margin:24px 0 0;font-size:13px;color:#777">Bacheca</p></div></body></html>`
}

function plain(paragraphs: string[], action?: { label: string; url: string }): string {
  return [...paragraphs, ...(action ? [`${action.label}: ${action.url}`] : []), '— Bacheca'].join('\n\n')
}

function message(to: string, subject: string, paragraphs: string[], action?: { label: string; url: string }): EmailMessage {
  return { to, subject, html: layout(paragraphs, action), text: plain(paragraphs, action) }
}

export function verificationEmail(to: string, url: string): EmailMessage {
  return message(
    to,
    'Conferma il tuo indirizzo email',
    ['Ciao,', 'per completare l’accesso a Bacheca conferma il tuo indirizzo email. Il link vale un’ora.', 'Se non hai chiesto tu di registrarti, ignora questo messaggio.'],
    { label: 'Conferma email', url },
  )
}

export function inviteEmail(to: string, url: string, expiresAt: Date): EmailMessage {
  const expires = new Intl.DateTimeFormat('it-IT', { dateStyle: 'long', timeZone: 'Europe/Rome' }).format(expiresAt)
  return message(
    to,
    'Il tuo invito a Bacheca',
    ['Ciao,', 'sei stato invitato a Bacheca, lo spazio dove persone e agenti AI lavorano negli stessi canali.', `Crea il tuo account con questo indirizzo email entro il ${expires}. Il link funziona una sola volta.`],
    { label: 'Accetta l’invito', url },
  )
}

export function inviteRequestNotice(to: string, request: { email: string; name: string | null; note: string | null }, adminUrl: string): EmailMessage {
  return message(
    to,
    'Nuova richiesta di invito',
    [
      `${request.name ? `${request.name} (${request.email})` : request.email} ha chiesto un invito a Bacheca.`,
      ...(request.note ? [`Nota: ${request.note}`] : []),
    ],
    { label: 'Gestisci le richieste', url: adminUrl },
  )
}
