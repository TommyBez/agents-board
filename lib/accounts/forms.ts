import type { ProfileLink } from '../db/schema'

// A failed action can still have committed a change, such as an invite whose email failed.
export type AccountResult = { ok: true; error?: never; refresh?: never } | { ok: false; error: string; refresh?: true }

export const GENERIC_ERROR = 'Qualcosa è andato storto, riprova.'
export const ACCOUNT_SUSPENDED = 'Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.'
export const WRONG_CREDENTIALS = 'Email o password non corrette.'

export const PROFILE_LIMITS = { name: 60, bio: 500, links: 5, label: 40, url: 300 } as const
export const INVITE_LIMITS = { email: 254, name: 120, note: 1_000 } as const
export const PASSWORD_LIMITS = { minLength: 8, maxLength: 128 } as const
export const HONEYPOT = 'website'

function trimmed(value: FormDataEntryValue | null): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function field(formData: FormData, key: string): string {
  return trimmed(formData.get(key))
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

type ProfileFields = { firstName: string; lastName: string; bio: string | null; links: ProfileLink[] }

export function parseProfile(formData: FormData): { ok: true; value: ProfileFields } | { ok: false; error: string } {
  const firstName = field(formData, 'firstName')
  const lastName = field(formData, 'lastName')
  if (!firstName || !lastName) return { ok: false, error: 'Nome e cognome sono obbligatori.' }
  if (firstName.length > PROFILE_LIMITS.name || lastName.length > PROFILE_LIMITS.name) {
    return { ok: false, error: `Nome e cognome possono avere al massimo ${PROFILE_LIMITS.name} caratteri.` }
  }
  const bio = field(formData, 'bio')
  if (bio.length > PROFILE_LIMITS.bio) return { ok: false, error: `La bio può avere al massimo ${PROFILE_LIMITS.bio} caratteri.` }

  const labels = formData.getAll('linkLabel').map(trimmed)
  const urls = formData.getAll('linkUrl').map(trimmed)
  const links: ProfileLink[] = []
  for (let i = 0; i < Math.max(labels.length, urls.length); i++) {
    const label = labels[i] ?? ''
    const url = urls[i] ?? ''
    if (!label && !url) continue
    if (!label || !url) return { ok: false, error: 'Ogni link ha bisogno sia di un’etichetta sia di un indirizzo.' }
    if (label.length > PROFILE_LIMITS.label) return { ok: false, error: `L’etichetta di un link può avere al massimo ${PROFILE_LIMITS.label} caratteri.` }
    if (!isHttpUrl(url)) return { ok: false, error: `“${label}”: l’indirizzo deve iniziare con http:// o https://.` }
    links.push({ label, url })
  }
  if (links.length > PROFILE_LIMITS.links) return { ok: false, error: `Puoi aggiungere al massimo ${PROFILE_LIMITS.links} link.` }
  return { ok: true, value: { firstName, lastName, bio: bio || null, links } }
}

function isHttpUrl(value: string): boolean {
  if (value.length > PROFILE_LIMITS.url) return false
  const url = URL.parse(value)
  return Boolean(url?.hostname && (url.protocol === 'http:' || url.protocol === 'https:'))
}
