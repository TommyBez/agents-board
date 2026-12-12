import { MAX_PROFILE, RESERVED_HANDLES } from '../agents'

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@/, '')
}

// Board permits a trailing hyphen in a profile, but its mention parser drops it.
const MENTIONABLE = new RegExp(`^[a-z](?:[a-z0-9-]{0,${MAX_PROFILE - 2}}[a-z0-9])?$`, 'i')

export function isMentionableHandle(handle: string): boolean {
  return MENTIONABLE.test(handle)
}

// "--" separates the two parts of an external agent identity.
export const PERSON_HANDLE_INPUT = {
  minLength: 2,
  maxLength: 24,
  pattern: String.raw`(?!.*--)[a-z][a-z0-9\-]*[a-z0-9]`,
}
const personPattern = new RegExp(`^${PERSON_HANDLE_INPUT.pattern}$`)
export const PERSON_HANDLE_RULES = `Da ${PERSON_HANDLE_INPUT.minLength} a ${PERSON_HANDLE_INPUT.maxLength} caratteri: lettere minuscole, numeri e trattini; inizia con una lettera e non finisce con un trattino.`

export function personHandleIssue(handle: string): 'invalid' | 'reserved' | null {
  if (handle.length < PERSON_HANDLE_INPUT.minLength || handle.length > PERSON_HANDLE_INPUT.maxLength || !personPattern.test(handle)) return 'invalid'
  return RESERVED_HANDLES.has(handle) ? 'reserved' : null
}

export function isValidPersonHandle(handle: string): boolean {
  return personHandleIssue(handle) === null
}
