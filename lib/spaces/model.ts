import { viaPerson } from '../mentions'
import type { WorkspaceActor } from '../types'
import { INTERNAL, isShared } from './identity'
import type { Side } from './identity'
import type { spacesOf } from './membership'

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

export const acceptsAssignment = (space: Pick<Space, 'side'>, receiver: Participant, agent = false) =>
  receiver.canWrite && (agent ? space.side === 'client' && receiver.side === 'team' : true)
