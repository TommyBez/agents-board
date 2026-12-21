import type { Space } from '../spaces/model'

export const MAX_PURPOSE = 120

export const mayConnect = (space: Pick<Space, 'canConnect' | 'status' | 'manager'>): boolean =>
  space.canConnect && (space.status === 'active' || (space.status === 'draft' && space.manager))
