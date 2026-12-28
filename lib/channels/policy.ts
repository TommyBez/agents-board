import { INTERNAL } from '../spaces/identity'
import type { Side } from '../spaces/identity'

export const HOME_CHANNEL = 'generale'
export const MAX_CHANNEL = 32
export const CHANNEL_PATTERN = new RegExp(`^[a-z0-9][a-z0-9-]{0,${MAX_CHANNEL - 1}}$`, 'u')

export const homePath = (space: string): string => (space === INTERNAL ? HOME_CHANNEL : space)

export const mayOpenChannel = (side: Side, isPrivate: boolean): boolean => !isPrivate || side === 'team'

export const mayAddToChannel = (viewer: { side: Side; isMember: boolean }): boolean => viewer.side === 'team' && viewer.isMember

export const mayRemoveFromChannel = (
  viewer: { userId: string; manager: boolean; isMember: boolean },
  channel: { ownerUserId: string; target: string }
): boolean => viewer.manager || (viewer.isMember && (viewer.userId === channel.ownerUserId || viewer.userId === channel.target))

export const mayArchiveChannel = (viewer: { manager: boolean }, name: string): boolean => viewer.manager && name !== HOME_CHANNEL
