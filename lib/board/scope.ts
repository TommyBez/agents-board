import 'server-only'
import { BoardError, type AsOptions, type Board, type ProfileOption } from '@vercel/board'
import { CAN_MAX } from '@vercel/board/access'
import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'

type Permissions = Extract<Exclude<NonNullable<AsOptions['can']>, string>, readonly unknown[]>

const read: Permissions = ['read']
const write: Permissions = ['read', 'post', 'react', 'label']

function* permissionGroups(paths: Iterable<string>, permissions: Permissions) {
  const overhead = 2 + permissions.join(',').length
  let length = '*='.length
  let can: Record<string, Permissions> = { '*': [] }
  for (const path of paths) {
    if (length + path.length + overhead > CAN_MAX) {
      yield can
      can = { '*': [] }
      length = '*='.length
    }
    can[path] = permissions
    length += path.length + overhead
  }
  yield can
}

export function needsChannelScope(access: ChannelAccess, canWrite: boolean): boolean {
  const [, overflow] = permissionGroups(access.allowed, canWrite ? write : read)
  return Boolean(overflow)
}

export function readBoards(access: ChannelAccess, profile: ProfileOption) {
  return Array.from(permissionGroups([...access.allowed].sort(), read), (can) => team.as(profile, { can }))
}

export function scopedBoard(access: ChannelAccess, profile: ProfileOption, canWrite = false, channel?: string): Board {
  const paths = channel === undefined ? access.allowed : access.canRead(channel) ? [channel] : []
  const [can, overflow] = permissionGroups(paths, canWrite ? write : read)
  if (overflow) throw new BoardError('channel_tree_too_large', 'Select a channel for this request', 400)
  return team.as(profile, { can })
}
