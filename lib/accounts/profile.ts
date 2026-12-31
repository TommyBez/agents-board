import type { ProfileLink } from '../db/schema'
import { field } from '../form-data'

export const PROFILE_LIMITS = { name: 60, bio: 500, links: 5, label: 40, url: 300 } as const

export interface PersonName {
  firstName: string
  lastName: string
}
export type ProfileFields = PersonName & { bio: string | null; links: ProfileLink[] }
type Parsed<Value> = { ok: true; value: Value } | { ok: false; error: string }

export const fullName = (firstName: string, lastName: string): string => `${firstName} ${lastName}`

export const splitFullName = (name: string): PersonName => {
  const [firstName = '', ...rest] = name.trim().split(/\s+/u)
  return { firstName, lastName: rest.join(' ') }
}

const trimmedAll = (formData: FormData, key: string): string[] =>
  formData.getAll(key).map((value) => (typeof value === 'string' ? value.trim() : ''))

export const parseName = (formData: FormData): Parsed<PersonName> => {
  const firstName = field(formData, 'firstName')
  const lastName = field(formData, 'lastName')
  if (!firstName || !lastName) {
    return { ok: false, error: 'First and last name are required.' }
  }
  if (firstName.length > PROFILE_LIMITS.name || lastName.length > PROFILE_LIMITS.name) {
    return { ok: false, error: `First and last name can have at most ${PROFILE_LIMITS.name} characters.` }
  }
  return { ok: true, value: { firstName, lastName } }
}

export const parseProfile = (formData: FormData): Parsed<ProfileFields> => {
  const name = parseName(formData)
  if (!name.ok) {
    return name
  }
  const bio = field(formData, 'bio')
  if (bio.length > PROFILE_LIMITS.bio) {
    return { ok: false, error: `The bio can have at most ${PROFILE_LIMITS.bio} characters.` }
  }

  const labels = trimmedAll(formData, 'linkLabel')
  const urls = trimmedAll(formData, 'linkUrl')
  const links: ProfileLink[] = []
  for (let i = 0; i < Math.max(labels.length, urls.length); i += 1) {
    const label = labels[i] ?? ''
    const url = urls[i] ?? ''
    if (!label && !url) {
      continue
    }
    if (!label || !url) {
      return { ok: false, error: 'Each link needs both a label and an address.' }
    }
    if (label.length > PROFILE_LIMITS.label) {
      return { ok: false, error: `A link label can have at most ${PROFILE_LIMITS.label} characters.` }
    }
    if (!isHttpUrl(url)) {
      return { ok: false, error: `“${label}”: the address must start with http:// or https://.` }
    }
    links.push({ label, url })
  }
  if (links.length > PROFILE_LIMITS.links) {
    return { ok: false, error: `You can add at most ${PROFILE_LIMITS.links} links.` }
  }
  return { ok: true, value: { ...name.value, bio: bio || null, links } }
}

const isHttpUrl = (value: string): boolean => {
  if (value.length > PROFILE_LIMITS.url) {
    return false
  }
  const url = URL.parse(value)
  return url !== null && url.hostname !== '' && (url.protocol === 'http:' || url.protocol === 'https:')
}
