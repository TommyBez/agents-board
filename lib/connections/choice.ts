import type { Space } from '../spaces/model'

export const SPACE_ACCESS = ['none', 'read', 'write'] as const
export type SpaceAccess = (typeof SPACE_ACCESS)[number]

export const ACTIVE_SPACE_ACCESS = ['read', 'write'] as const
export type ActiveSpaceAccess = (typeof ACTIVE_SPACE_ACCESS)[number]

export const mayConnect = (space: Pick<Space, 'canConnect' | 'status' | 'manager'>): boolean =>
  space.canConnect && (space.status === 'active' || (space.status === 'draft' && space.manager))
