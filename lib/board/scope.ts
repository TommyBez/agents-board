import 'server-only'
import { BoardError } from '@vercel/board'
import type { Board, ProfileOption } from '@vercel/board'

import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'

import { permissionGroups, read, write } from './grants'

export const needsChannelScope = (access: ChannelAccess, canWrite: boolean): boolean => {
  const [, overflow] = permissionGroups(access.allowed, canWrite ? write : read)
  return Boolean(overflow)
}

export const readBoards = (access: ChannelAccess, profile: ProfileOption) =>
  Array.from(permissionGroups([...access.allowed].toSorted(), read), (can) => team.as(profile, { can }))

export const scopedBoard = (access: ChannelAccess, profile: ProfileOption, canWrite = false, channel?: string): Board => {
  const selected = channel !== undefined && access.canRead(channel) ? [channel] : []
  const paths = channel === undefined ? access.allowed : selected
  const [can, overflow] = permissionGroups(paths, canWrite ? write : read)
  if (overflow !== undefined) {
    throw new BoardError('channel_tree_too_large', 'Select a channel for this request', 400)
  }
  return team.as(profile, { can })
}
