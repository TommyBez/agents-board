import 'server-only'
import { notFound } from 'next/navigation'
import { cache } from 'react'

import { fullName } from '@/lib/accounts/profile'
import { ensureSeeded } from '@/lib/bootstrap'
import { channelDirectory } from '@/lib/channels/directory'
import { getChannelMembers } from '@/lib/channels/members'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { db } from '@/lib/db'
import { followedChannels, inboxRows, threadFollowed, unreadSummary } from '@/lib/inbox/board'
import type { InboxView } from '@/lib/inbox/model'
import { readThread, threadPage } from '@/lib/messages/queries'
import { listSchedules } from '@/lib/messages/schedules'
import { listActors } from '@/lib/people'
import { requireInternalUser } from '@/lib/session'
import { taskList } from '@/lib/tasks/queries'
import type { NamedActor } from '@/lib/types'

export const decodedParam = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return notFound()
  }
}

export const workspaceSession = cache(async () => {
  const member = await requireInternalUser()
  return { member, access: await channelAccess(db, member.userId, INTERNAL_SCOPE) }
})

type Session = Awaited<ReturnType<typeof workspaceSession>>

const loader = <Args extends unknown[], Result>(load: (session: Session, ...args: Args) => Promise<Result>) =>
  cache(async (...args: Args) => await load(await workspaceSession(), ...args))

export const viewerActor = cache(async (): Promise<NamedActor> => {
  const { member } = await workspaceSession()
  return { handle: member.handle, name: fullName(member.firstName, member.lastName), kind: 'human' }
})

export const actors = loader(async ({ member }) => await listActors(member))

export const person = cache(async (handle: string) => {
  const everyone = await actors()
  return everyone.find((actor) => actor.handle === handle) ?? notFound()
})

export const channelSession = cache(async (channel: string) => {
  const session = await workspaceSession()
  if (!session.access.canRead(channel)) {
    notFound()
  }
  return session
})

export const channelThreads = cache(async (channel: string, pages: number) => {
  const { member } = await channelSession(channel)
  if (channel === HOME_CHANNEL) {
    await ensureSeeded().catch((error: unknown) => {
      console.error('[t-board] seed failed:', error)
    })
  }
  return await threadPage(channel, member, pages)
})

export const channelMembers = cache(async (channel: string) => {
  const { member } = await channelSession(channel)
  return await getChannelMembers(channel, member)
})

export const channelTasks = cache(async (channel: string) => {
  const { member, access } = await channelSession(channel)
  return await taskList(member, access, { channel })
})

export const workspaceTasks = loader(
  async ({ member, access }, project: string) => await taskList(member, access, { project: project || undefined })
)

export const followed = loader(async ({ member, access }) => await followedChannels(member.handle, access))

export const directory = loader(async ({ member, access }) => await channelDirectory(member, access))

export const unread = loader(async ({ member, access }) => await unreadSummary(member, access))

export const threadUnread = cache(async (id: string) => {
  const summary = await unread()
  return summary.ids.includes(id) || summary.more
})

export const inbox = loader(async ({ member, access }, view: InboxView) => await inboxRows(member, access, view))

export const schedules = loader(async ({ member, access }) => await listSchedules(access, member.handle))

export const thread = loader(
  async ({ member, access }, id: string, all: boolean, reveal: string) =>
    await readThread(id, member, access, { all, reveal: reveal || undefined })
)

export const threadFollowing = loader(async ({ member, access }, id: string) => await threadFollowed(member, access, id))
