import { MAX_TASK_TEXT } from '../board/limits'

const expectedSeparator = '\n\nRisultato atteso · '
export const MAX_ASSIGNMENT_INPUT = MAX_TASK_TEXT - expectedSeparator.length

export function assignmentText(text: string, expectedResult: string) {
  const full = text.trim() + expectedSeparator + expectedResult.trim()
  if (!text.trim() || !expectedResult.trim() || full.length > MAX_TASK_TEXT)
    throw new SpaceError('Riduci obiettivo e risultato atteso. L’incarico completo deve stare entro 1.000 caratteri.')
  return full
}

export const INTERNAL = 'interno'
export const SHARED_PATH = /^s-[a-f0-9]{24}$/
export const SPACES = '/spazi'
export const spacePath = (path: string) => (path === INTERNAL ? '/c/generale' : `${SPACES}/${encodeURIComponent(path)}`)
export const sharedThreadPath = (path: string, id: string) => `${spacePath(path)}?thread=${encodeURIComponent(id)}`
export const acceptPath = (token: string) => `${SPACES}?invito=${encodeURIComponent(token)}`
export const SPACE_INVITE = /^sp_[A-Za-z0-9_-]{43}$/
export const DEFAULT_EXAMPLE = 'Puoi controllare questa bozza e indicarmi le tre correzioni principali?'
export type SpaceStatus = 'draft' | 'active' | 'paused' | 'archived'
export type Side = 'studio' | 'client'
export interface Space {
  id: string
  name: string
  path: string
  status: SpaceStatus
  purpose: string
  example: string
  side: Side
  manager: boolean
  canConnect: boolean
  reminders: boolean
  welcomed: boolean
  contact: boolean
}
export type SpaceOption = Pick<Space, 'id' | 'name' | 'path' | 'side'>
export type ConnectionOption = SpaceOption & { current: boolean }
export function spaceTitle(space: Pick<Space, 'id' | 'name'>) {
  if (space.id === INTERNAL) return 'Interno'
  return space.name.toLowerCase() === INTERNAL ? `${space.name} · Condiviso` : space.name
}
export const sideTitle = (side: Side, name: string) => (side === 'studio' ? 'Team' : name)
export const publicSide = (side: Side) => (side === 'studio' ? 'team' : 'client')
export const spaceState = { draft: 'Bozza', active: 'Attivo', paused: 'Sospeso', archived: 'Archiviato' } as const
export class SpaceError extends Error {}

export interface Participant {
  handle: string
  name: string
  kind: 'human' | 'external-agent'
  side: Side
  via?: string
  contact: boolean
  canWrite: boolean
  purpose: string
  seen?: string
}

export function acceptsAssignment(space: Pick<Space, 'side'>, receiver: Participant, agent = false) {
  return receiver.canWrite && (agent ? space.side === 'client' && receiver.side === 'studio' : true)
}
