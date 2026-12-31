import type { AuthorKind, WorkspaceActor } from '../types'
import { isShared } from './identity'
import type { Side } from './identity'

export type SpaceStatus = 'draft' | 'active' | 'paused' | 'archived'
export interface Space {
  id: string
  name: string
  path: string
  status: SpaceStatus
  purpose: string
  side: Side
  manager: boolean
  canConnect: boolean
  reminders: boolean
  welcomed: boolean
  contact: boolean
}
export type SpaceOption = Pick<Space, 'id' | 'name' | 'path' | 'side'>
export const spaceTitle = (space: Pick<Space, 'id' | 'name'>) => {
  if (!isShared(space)) {
    return 'Internal'
  }
  return space.name.toLowerCase() === 'internal' ? `${space.name} · Shared` : space.name
}
export const SIDE_NAME: Record<Side, string> = { team: 'Team', client: 'Client' }
export const sideTitle = (side: Side, client: string): string => (side === 'client' ? client : 'Team')
export const spaceState = { draft: 'Draft', active: 'Active', paused: 'Suspended', archived: 'Archived' } as const
export class SpaceError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'SpaceError'
  }
}

export interface Participant extends WorkspaceActor {
  kind: AuthorKind
  firstName: string
  side: Side
  contact: boolean
  manager: boolean
  canWrite: boolean
  seen?: string
}

export const takesWorkFromAgents = ({ canWrite, side }: Participant): boolean => canWrite && side === 'team'
