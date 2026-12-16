import 'server-only'
import type { AsOptions, Board, ProfileOption } from '@vercel/board'
import { CAN_MAX } from '@vercel/board/access'
import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'

type Permissions = Extract<Exclude<NonNullable<AsOptions['can']>, string>, readonly unknown[]>

const read: Permissions = ['read']
const write: Permissions = ['read', 'post', 'react', 'label']

export function needsChannelScope(access: ChannelAccess, canWrite: boolean): boolean {
  const overhead = 2 + (canWrite ? write : read).join(',').length
  let length = '*='.length
  for (const path of access.allowed) {
    length += path.length + overhead
    if (length > CAN_MAX) return true
  }
  return false
}

export function scopedBoard(access: ChannelAccess, profile: ProfileOption, canWrite = false, channel?: string): Board {
  const can: Record<string, Permissions> = { '*': [] }
  const permissions = canWrite ? write : read
  if (channel === undefined) {
    for (const path of access.allowed) can[path] = permissions
  } else if (access.canRead(channel)) can[channel] = permissions
  return team.as(profile, { can })
}
