import 'server-only'
import { DEV_PROFILE } from '@/lib/agents'
import { channelAccess } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'

import { isOpen, membership } from './access'
import { isShared } from './identity'
import type { Space } from './model'

export interface SpaceSession {
  member: SessionMember
  space: Space
  access: ChannelAccess
  agents: ReadonlySet<string>
}

export const sessionIn = async (member: SessionMember, space: Space): Promise<SpaceSession> => ({
  member,
  space,
  access: await channelAccess(db, member.userId, { organizationId: space.id }),
  agents: new Set(member.isAdmin && !isShared(space) ? [DEV_PROFILE] : []),
})

export const openSession = async (member: SessionMember, slug: string): Promise<SpaceSession | null> => {
  const space = await membership(db, member.userId, slug)
  return space && isOpen(space) ? await sessionIn(member, space) : null
}
