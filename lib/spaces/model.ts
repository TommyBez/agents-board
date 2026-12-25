import { viaPerson } from '../mentions'
import type { WorkspaceActor } from '../types'
import type { spacesOf } from './membership'

export const INTERNAL = 'interno'
export const SHARED_PATH = /^s-[a-f0-9]{24}$/u

export const SIDES = ['team', 'client'] as const
export type Side = (typeof SIDES)[number]

export const newSharedPath = (): string => `s-${crypto.randomUUID().replaceAll('-', '').slice(0, 24)}`

export const isShared = (space: string | { id: string }): boolean => (typeof space === 'string' ? space : space.id) !== INTERNAL

export const MAX_SPACE_NAME = 64
export const MAX_SPACE_PURPOSE = 240
export const MAX_AGENT_PURPOSE = 120
export const MAX_EXAMPLE = 500
export const MAX_DECISION_TEXT = 500
export const DECISION_TTL_MS = 7 * 24 * 60 * 60 * 1000
export const REMINDER_DELAY_HOURS = 24

export const DEFAULT_EXAMPLE = 'Puoi controllare questa bozza e indicarmi le tre correzioni principali?'
export type Space = Awaited<ReturnType<typeof spacesOf>>[number]
export type SpaceIntro = Pick<Space, 'id' | 'name' | 'path' | 'purpose' | 'example'>
export type SpaceOption = Pick<Space, 'id' | 'name' | 'path' | 'side'>
export const spaceTitle = (space: Pick<Space, 'id' | 'name'>) => {
  if (!isShared(space)) {
    return 'Interno'
  }
  return space.name.toLowerCase() === INTERNAL ? `${space.name} · Condiviso` : space.name
}
export const sideTitle = (side: Side, name: string) => (side === 'team' ? 'Team' : name)
export const spaceState = { draft: 'Bozza', active: 'Attivo', paused: 'Sospeso', archived: 'Archiviato' } as const

export interface Participant extends WorkspaceActor {
  kind: 'human' | 'external-agent'
  side: Side
  contact: boolean
  canWrite: boolean
  purpose: string
  seen?: string
}

export const participantRole = (person: Participant): string => {
  if (person.via !== undefined) {
    return `Agente ${viaPerson(person.via)}`
  }
  return person.contact ? 'Referente' : 'Partecipante'
}

export const mayConnect = (space: Pick<Space, 'canConnect' | 'status' | 'manager'>): boolean =>
  space.canConnect && (space.status === 'active' || (space.status === 'draft' && space.manager))

export const acceptsAssignment = (space: Pick<Space, 'side'>, receiver: Participant, agent: boolean) =>
  receiver.canWrite && (!agent || (space.side === 'client' && receiver.side === 'team'))
