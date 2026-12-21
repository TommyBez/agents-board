import 'server-only'
import { BoardError } from '@vercel/board'
import type { AsOptions, Board, ProfileOption } from '@vercel/board'
import { CAN_MAX } from '@vercel/board/access'

import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'

type Permissions = Extract<Exclude<NonNullable<AsOptions['can']>, string>, readonly unknown[]>

const read: Permissions = ['read']
const write: Permissions = ['read', 'post', 'react', 'label']

const { length: EMPTY_LENGTH } = '*='

const permissionGroups = function* permissionGroups(paths: Iterable<string>, permissions: Permissions) {
  const overhead = 2 + permissions.join(',').length
  let length = EMPTY_LENGTH
  let can: Record<string, Permissions> = { '*': [] }
  for (const path of paths) {
    if (length + path.length + overhead > CAN_MAX) {
      yield can
      can = { '*': [] }
      length = EMPTY_LENGTH
    }
    can[path] = permissions
    length += path.length + overhead
  }
  yield can
}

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
