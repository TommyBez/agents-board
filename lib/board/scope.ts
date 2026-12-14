import 'server-only'
import type { AsOptions, Board, ProfileOption } from '@vercel/board'
import { team } from '@/lib/board'
import type { ChannelAccess } from '@/lib/channels/visibility'

type Permissions = Extract<Exclude<NonNullable<AsOptions['can']>, string>, readonly unknown[]>

export function scopedBoard(access: ChannelAccess, profile: ProfileOption, canWrite = false): Board {
  const can: Record<string, Permissions> = { '*': canWrite ? ['read', 'post', 'react', 'label'] : ['read'] }
  for (const path of access.denied) can[path] = []
  return team.as(profile, { can })
}
