import 'server-only'
import type { Board, MessageView } from '@vercel/board'

import type { Identities } from '@/lib/agents'
import { team } from '@/lib/board'
import { scopedBoard } from '@/lib/board/scope'
import { readableRoot } from '@/lib/board/threads'
import { channelAt } from '@/lib/channels/visibility'
import type { ChannelAccess } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { listExternalAgentIdentities } from '@/lib/external-agents'
import type { SessionMember } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import { participants, withExactMentions } from '@/lib/spaces/directory'
import { takesWorkFromAgents } from '@/lib/spaces/model'
import type { Participant, Space } from '@/lib/spaces/model'
import { sessionIn } from '@/lib/spaces/session'
import type { SpaceSession } from '@/lib/spaces/session'

import { actsInPerson } from './permissions'
import type { TaskViewer } from './permissions'

export interface TaskActor extends TaskViewer {
  space: Space
  board: Board
  identities: () => Promise<Identities>
  live: () => Promise<ChannelAccess>
  writeText: (channel: string, text: string, to?: string) => Promise<string>
}

export const taskViewer = ({ member, space, agents }: SpaceSession) => ({ space, agents, profile: member.handle, person: member })

export const taskActor = (session: SpaceSession, channel: string): TaskActor => {
  const { member, space, access, agents } = session
  let known: Promise<Identities> | undefined
  const identities = async () => await (known ??= listExternalAgentIdentities(space.id))
  return {
    ...taskViewer(session),
    board: scopedBoard(access, member.handle, true, channel),
    identities,
    live: access.recheck,
    writeText: async (path, text, to) => await withExactMentions(text, space, access.at(path), { to, agents, identities }),
  }
}

export const taskFor = async (
  member: SessionMember,
  id: string
): Promise<{ actor: TaskActor; root: MessageView; reads: boolean } | null> => {
  const root = await readableRoot(id, { canRead: () => true })
  const channel = root && (await channelAt(db, root.channel))
  if (!channel) {
    return null
  }
  const spaces = await openSpaces(db, member.userId)
  const space = spaces.find((candidate) => candidate.id === channel.organizationId)
  if (!space) {
    return null
  }
  const session = await sessionIn(member, space)
  const reads = session.access.canRead(root.channel)
  if (!reads && !space.manager) {
    return null
  }
  const actor = taskActor(session, root.channel)
  return { actor: reads ? actor : { ...actor, board: team }, root, reads }
}

const presentIn = async ({ space, agents, live }: TaskActor, channel: string, reads: boolean): Promise<Participant[]> => {
  if (!reads) {
    return await participants(space, { channel: { path: channel, isPrivate: true } })
  }
  const access = await live()
  return await participants(space, { channel: access.at(channel), agents })
}

export const receiversIn = async (actor: TaskActor, channel: string, reads = true): Promise<Participant[]> => {
  const present = await presentIn(actor, channel, reads)
  return present.filter(actsInPerson(actor) ? ({ canWrite }) => canWrite : takesWorkFromAgents)
}
