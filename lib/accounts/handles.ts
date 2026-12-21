import { EXTERNAL_AGENT_SEPARATOR, MAX_PROFILE, RESERVED_HANDLES } from '../agents'

export const MAX_HANDLE_INPUT = 64

export const normalizeHandle = (raw: string): string => raw.trim().toLowerCase().replace(/^@/u, '')

const MENTIONABLE = new RegExp(`^[A-Za-z](?:[A-Za-z0-9-]{0,${MAX_PROFILE - 2}}[A-Za-z0-9])?$`, 'u')

export const isMentionableHandle = (handle: string): boolean => MENTIONABLE.test(handle)

export const PERSON_HANDLE_INPUT = {
  minLength: 2,
  maxLength: 24,
  pattern: String.raw`(?!.*${EXTERNAL_AGENT_SEPARATOR})[a-z][a-z0-9\-]*[a-z0-9]`,
}
const personPattern = new RegExp(`^${PERSON_HANDLE_INPUT.pattern}$`, 'u')
export const PERSON_HANDLE_RULES = `Usa da ${PERSON_HANDLE_INPUT.minLength} a ${PERSON_HANDLE_INPUT.maxLength} lettere minuscole, numeri o trattini singoli. Inizia con una lettera e termina con una lettera o un numero.`

export type HandleIssue = 'invalid' | 'reserved' | 'taken'

export const HANDLE_PROBLEMS: Record<HandleIssue, string> = {
  taken: 'Questo identificativo è già in uso. Scegline un altro.',
  reserved: 'Questo nome è riservato.',
  invalid: PERSON_HANDLE_RULES,
}

export const personHandleIssue = (handle: string): Exclude<HandleIssue, 'taken'> | null => {
  if (handle.length < PERSON_HANDLE_INPUT.minLength || handle.length > PERSON_HANDLE_INPUT.maxLength || !personPattern.test(handle)) {
    return 'invalid'
  }
  return RESERVED_HANDLES.has(handle) ? 'reserved' : null
}

export const isValidPersonHandle = (handle: string): boolean => personHandleIssue(handle) === null

export const suggestedHandle = (name: string): string => {
  const handle = name
    .normalize('NFKD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/^[^a-z]+/u, '')
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .slice(0, PERSON_HANDLE_INPUT.maxLength)
    .replace(/-$/u, '')
  return isValidPersonHandle(handle) ? handle : ''
}
