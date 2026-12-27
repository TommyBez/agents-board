import 'server-only'
import { cookies } from 'next/headers'

import { channelAccess, publicOnly } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'

import { isOpen, isReachable, membership } from './access'
import { isShared } from './identity'
import { agentsFor, levelsIn } from './internal-agents'
import type { Space } from './model'

export interface SpaceSession {
  member: SessionMember
  space: Space
  access: ChannelAccess
  agents: ReadonlySet<string>
  preview: boolean
}

export const PREVIEW_COOKIE = 'anteprima'

export const sessionIn = async (member: SessionMember, space: Space): Promise<SpaceSession> => {
  const [access, agents] = await Promise.all([
    channelAccess(db, member.userId, { organizationId: space.id }),
    agentsFor(db, member.userId, space.id),
  ])
  return { member, space, access, agents, preview: false }
}

export const reachSession = async (member: SessionMember, slug: string): Promise<SpaceSession | null> => {
  const space = await membership(db, member.userId, slug)
  return space && isReachable(space) ? await sessionIn(member, space) : null
}

export const openSession = async (member: SessionMember, slug: string): Promise<SpaceSession | null> => {
  const session = await reachSession(member, slug)
  return session && isOpen(session.space) ? session : null
}

export const viewSession = async (member: SessionMember, slug: string): Promise<SpaceSession | null> => {
  const session = await openSession(member, slug)
  if (session?.space.manager !== true || !isShared(session.space)) {
    return session
  }
  const store = await cookies()
  if (store.get(PREVIEW_COOKIE)?.value !== slug) {
    return session
  }
  const levels = await levelsIn(db, session.space.id)
  const agents = new Set([...levels].flatMap(([agent, level]) => (level === 'everyone' ? [agent] : [])))
  return { ...session, preview: true, access: publicOnly(session.access), agents }
}
