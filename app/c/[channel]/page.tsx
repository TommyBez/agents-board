import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { Suspense } from 'react'
import { supportsScheduledFiles } from '@/lib/board/connection'
import { getChannelMembers } from '@/lib/channels/members'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelVisibility, isReadable } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { threadPage } from '@/lib/messages/queries'
import { streamKey, membersKey, workspaceKey } from '@/lib/workspace'
import { loadWorkspace } from '@/lib/workspace-query'
import { requireOnboardedUser } from '@/lib/session'
import { ensureSeeded } from '@/lib/seed'
import { WorkspaceShell } from '@/components/bacheca/workspace-shell'

interface ChannelPageProps {
  params: Promise<{ channel: string }>
}

export async function generateMetadata({ params }: ChannelPageProps): Promise<Metadata> {
  const { channel } = await params
  return { title: `#${channel} — Bacheca` }
}

export default async function ChannelPage({ params }: ChannelPageProps) {
  const { channel } = await params
  if (!CHANNEL_PATTERN.test(channel)) notFound()

  const user = await requireOnboardedUser()

  if (!isReadable(await channelVisibility(pool, channel, user.userId))) notFound()

  await ensureSeeded()
  const [workspace, threads, members] = await Promise.all([
    loadWorkspace(user),
    threadPage(channel, user.handle),
    getChannelMembers(channel, user.userId),
  ])

  return (
    <Suspense>
      <WorkspaceShell
        channel={channel}
        viewer={user.handle}
        scheduledFiles={supportsScheduledFiles()}
        isAdmin={user.isAdmin}
        fallback={{
          [workspaceKey]: workspace,
          [streamKey(channel)]: threads,
          [membersKey(channel)]: members,
        }}
      />
    </Suspense>
  )
}
