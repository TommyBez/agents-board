import 'server-only'
import { notFound, redirect } from 'next/navigation'
import { cache } from 'react'

import { fullName } from '@/lib/accounts/profile'
import { team } from '@/lib/board'
import { hasExternalSync } from '@/lib/board/sync'
import { rootContaining } from '@/lib/board/threads'
import { ensureSeeded } from '@/lib/bootstrap'
import { channelDirectory } from '@/lib/channels/directory'
import { getChannelMembers } from '@/lib/channels/members'
import { HOME_CHANNEL } from '@/lib/channels/policy'
import { followedChannels, inboxRows, threadNotifications, unreadSummary } from '@/lib/inbox/board'
import type { InboxView } from '@/lib/inbox/model'
import { readThread, threadPage } from '@/lib/messages/queries'
import { listSchedules } from '@/lib/messages/schedules'
import { requireOnboardedUser } from '@/lib/session'
import { isOpen } from '@/lib/spaces/access'
import { participants } from '@/lib/spaces/directory'
import { INTERNAL, isShared } from '@/lib/spaces/identity'
import { accessPath, returnTo } from '@/lib/spaces/routes'
import { reachSession, viewSession } from '@/lib/spaces/session'
import { taskList } from '@/lib/tasks/queries'
import type { NamedActor } from '@/lib/types'

export const decodedParam = (value: string) => {
  try {
    return decodeURIComponent(value)
  } catch {
    return notFound()
  }
}

export const realSession = cache(
  async (slug: string) => (await reachSession(await requireOnboardedUser(returnTo(slug)), slug)) ?? notFound()
)

export const spaceSession = cache(
  async (slug: string) => (await viewSession(await requireOnboardedUser(returnTo(slug)), slug)) ?? (await realSession(slug))
)

export const previewing = cache(async (slug: string) => {
  if (!isShared(slug)) {
    return false
  }
  const { preview } = await spaceSession(slug)
  return preview
})

export const workspaceSession = cache(async (slug: string) => {
  const session = await spaceSession(slug)
  return isOpen(session.space) ? session : redirect(accessPath(slug))
})

export const personalSession = cache(async (slug: string) => {
  const session = await workspaceSession(slug)
  return session.preview ? notFound() : session
})

export const managedSpace = cache(async (slug: string) => {
  const session = await realSession(slug)
  return session.space.manager ? session : notFound()
})

export const viewerActor = cache(async (slug: string): Promise<NamedActor> => {
  const { member } = await spaceSession(slug)
  return { handle: member.handle, name: fullName(member.firstName, member.lastName), kind: 'human' }
})

export const actors = cache(async (slug: string) => {
  const { space, agents } = await spaceSession(slug)
  return await participants(space, { agents })
})

export const followed = cache(async (slug: string) => await followedChannels(await spaceSession(slug)))

export const directory = cache(async (slug: string) => await channelDirectory(await spaceSession(slug)))

export const unread = cache(async (slug: string) => await unreadSummary(await spaceSession(slug)))

export const channelSession = cache(async (slug: string, name: string) => {
  const session = await workspaceSession(slug)
  return { ...session, channel: session.access.named(name) ?? notFound() }
})

export const channelThreads = cache(async (slug: string, name: string, pages: number) => {
  const session = await channelSession(slug, name)
  if (slug === INTERNAL && name === HOME_CHANNEL) {
    await ensureSeeded().catch((error: unknown) => {
      console.error('[t-board] seed failed:', error)
    })
  }
  return await threadPage(session, session.channel, pages)
})

export const channelMembers = cache(async (slug: string, name: string) => {
  const session = await channelSession(slug, name)
  return await getChannelMembers(session, session.channel)
})

export const channelTasks = cache(async (slug: string, name: string) => {
  const session = await channelSession(slug, name)
  return await taskList(session, { channel: session.channel })
})

export const workspaceTasks = cache(
  async (slug: string, project: string) => await taskList(await workspaceSession(slug), { project: project || undefined })
)

export const inbox = cache(async (slug: string, view: InboxView) => await inboxRows(await personalSession(slug), view))

export const schedules = cache(async (slug: string) => await listSchedules(await personalSession(slug)))

export const thread = cache(
  async (slug: string, id: string, all: boolean, reveal: string, replies: number) =>
    await readThread(await workspaceSession(slug), id, { all, replies, reveal: reveal || undefined })
)

export const threadUnread = cache(async (slug: string, id: string) => {
  const summary = await unread(slug)
  return summary.ids.includes(id) || summary.more
})

export const threadNotificationState = cache(async (slug: string, id: string) => {
  const session = await workspaceSession(slug)
  return session.preview ? null : await threadNotifications(session, id)
})

export const boardExternalSync = cache(async () => await hasExternalSync(team))

export const channelExternalSync = cache(async (slug: string, name: string) => {
  const { channel } = await channelSession(slug, name)
  return await hasExternalSync(team, { channel: channel.path })
})

export const threadExternalSync = cache(async (slug: string, id: string) => {
  const { access } = await workspaceSession(slug)
  const root = await rootContaining(id, access)
  return root ? await hasExternalSync(team, { channel: root.channel, thread: root.id }) : true
})
