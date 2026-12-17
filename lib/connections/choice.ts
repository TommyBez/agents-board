import type { Space } from '../spaces/model'

export const MAX_PURPOSE = 120

export function mayConnect(space: Pick<Space, 'canConnect' | 'status' | 'manager'>): boolean {
  return space.canConnect && (space.status === 'active' || (space.status === 'draft' && space.manager))
}
