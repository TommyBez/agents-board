import { viaPerson } from '../mentions'
import type { WorkspaceActor } from '../types'
import { INTERNAL, isShared } from './identity'
import type { Side } from './identity'

export const DEFAULT_EXAMPLE = 'Puoi controllare questa bozza e indicarmi le tre correzioni principali?'
export type SpaceStatus = 'draft' | 'active' | 'paused' | 'archived'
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
export type SpaceIntro = Pick<Space, 'id' | 'name' | 'path' | 'purpose' | 'example'>
export type SpaceOption = Pick<Space, 'id' | 'name' | 'path' | 'side'>
export const spaceTitle = (space: Pick<Space, 'id' | 'name'>) => {
  if (!isShared(space)) {
    return 'Interno'
  }
  return space.name.toLowerCase() === INTERNAL ? `${space.name} · Condiviso` : space.name
}
export const SIDE_NAME: Record<Side, string> = { team: 'Team', client: 'Cliente' }
export const invitationsWaiting = (count: number): string => (count === 1 ? '1 invito da accettare' : `${count} inviti da accettare`)
export const sideTitle = (side: Side, name: string) => (side === 'team' ? 'Team' : name)
export const spaceState = { draft: 'Bozza', active: 'Attivo', paused: 'Sospeso', archived: 'Archiviato' } as const
export class SpaceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SpaceError'
  }
}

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

export const acceptsAssignment = (space: Pick<Space, 'side'>, receiver: Participant, agent = false) =>
  receiver.canWrite && (agent ? space.side === 'client' && receiver.side === 'team' : true)
