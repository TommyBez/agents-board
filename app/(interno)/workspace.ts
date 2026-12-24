import 'server-only'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'

import { fullName } from '@/lib/accounts/profile'
import { ensureSeeded } from '@/lib/bootstrap'
import { channelDirectory } from '@/lib/channels/directory'
import { getChannelMembers } from '@/lib/channels/members'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { followedChannels, inboxRows, threadFollowed, unreadSummary } from '@/lib/inbox/board'
import type { InboxView } from '@/lib/inbox/model'
import { readThread, threadPage } from '@/lib/messages/queries'
import { listSchedules } from '@/lib/messages/schedules'
import { requireOnboardedUser } from '@/lib/session'
import { participants } from '@/lib/spaces/directory'
import { INTERNAL } from '@/lib/spaces/identity'
import { openSession } from '@/lib/spaces/session'
import { taskList } from '@/lib/tasks/queries'
import type { NamedActor } from '@/lib/types'

export const decodedParam = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return notFound()
  }
}

export const workspaceSession = cache(async () => (await openSession(await requireOnboardedUser(), INTERNAL)) ?? redirect('/'))

export const viewerActor = cache(async (): Promise<NamedActor> => {
  const { member } = await workspaceSession()
  return { handle: member.handle, name: fullName(member.firstName, member.lastName), kind: 'human' }
})

export const actors = cache(async () => {
  const { space, agents } = await workspaceSession()
  return await participants(space, { agents })
})

export const channelSession = cache(async (name: string) => {
  const session = await workspaceSession()
  return { ...session, channel: session.access.named(name) ?? notFound() }
})

export const channelThreads = cache(async (name: string, pages: number) => {
  const session = await channelSession(name)
  if (name === HOME_CHANNEL) {
    await ensureSeeded().catch((error: unknown) => {
      console.error('[t-board] seed failed:', error)
    })
  }
  return await threadPage(session, session.channel, pages)
})

export const channelMembers = cache(async (name: string) => {
  const session = await channelSession(name)
  return await getChannelMembers(session, session.channel)
})

export const channelTasks = cache(async (name: string) => {
  const session = await channelSession(name)
  return await taskList(session, { channel: session.channel })
})

export const workspaceTasks = cache(async (project: string) => await taskList(await workspaceSession(), { project: project || undefined }))

export const followed = cache(async () => await followedChannels(await workspaceSession()))

export const directory = cache(async () => await channelDirectory(await workspaceSession()))

export const unread = cache(async () => await unreadSummary(await workspaceSession()))

export const threadUnread = cache(async (id: string) => {
  const summary = await unread()
  return summary.ids.includes(id) || summary.more
})

export const inbox = cache(async (view: InboxView) => await inboxRows(await workspaceSession(), view))

export const schedules = cache(async () => await listSchedules(await workspaceSession()))

export const thread = cache(
  async (id: string, all: boolean, reveal: string) => await readThread(await workspaceSession(), id, { all, reveal: reveal || undefined })
)

export const threadFollowing = cache(async (id: string) => await threadFollowed(await workspaceSession(), id))
