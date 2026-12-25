import type { profile } from '../db/schema'
import { field } from '../form-data'
import { demand } from '../user-error'

export const PROFILE_LIMITS = { name: 60, bio: 500, links: 5, label: 40, url: 300 } as const

export type PersonName = Pick<typeof profile.$inferSelect, 'firstName' | 'lastName'>
export type ProfileFields = PersonName & Pick<typeof profile.$inferSelect, 'bio' | 'links'>

export const fullName = ({ firstName, lastName }: PersonName): string => `${firstName} ${lastName}`

export const splitFullName = (name: string): PersonName => {
  const [firstName = '', ...rest] = name.trim().split(/\s+/u)
  return { firstName, lastName: rest.join(' ') }
}

const trimmedAll = (formData: FormData, key: string): string[] =>
  formData.getAll(key).map((value) => (typeof value === 'string' ? value.trim() : ''))

const isHttpUrl = (value: string): boolean => value.length <= PROFILE_LIMITS.url && /^https?:$/u.test(URL.parse(value)?.protocol ?? '')

export const parseName = (formData: FormData): PersonName => {
  const firstName = field(formData, 'firstName')
  const lastName = field(formData, 'lastName')
  demand(firstName !== '' && lastName !== '', 'Nome e cognome sono obbligatori.')
  demand(
    firstName.length <= PROFILE_LIMITS.name && lastName.length <= PROFILE_LIMITS.name,
    `Nome e cognome possono avere al massimo ${PROFILE_LIMITS.name} caratteri.`
  )
  return { firstName, lastName }
}

export const parseProfile = (formData: FormData): ProfileFields => {
  const name = parseName(formData)
  const bio = field(formData, 'bio')
  demand(bio.length <= PROFILE_LIMITS.bio, `La bio può avere al massimo ${PROFILE_LIMITS.bio} caratteri.`)

  const labels = trimmedAll(formData, 'linkLabel')
  const urls = trimmedAll(formData, 'linkUrl')
  const rows = Array.from({ length: Math.max(labels.length, urls.length) }, (_, row) => ({
    label: labels[row] ?? '',
    url: urls[row] ?? '',
  }))
  const links = rows.filter(({ label, url }) => label || url)
  for (const { label, url } of links) {
    demand(label !== '' && url !== '', 'Ogni link ha bisogno sia di un’etichetta sia di un indirizzo.')
    demand(label.length <= PROFILE_LIMITS.label, `L’etichetta di un link può avere al massimo ${PROFILE_LIMITS.label} caratteri.`)
    demand(isHttpUrl(url), `“${label}”: l’indirizzo deve iniziare con http:// o https://.`)
  }
  demand(links.length <= PROFILE_LIMITS.links, `Puoi aggiungere al massimo ${PROFILE_LIMITS.links} link.`)
  return { ...name, bio: bio || null, links }
}
