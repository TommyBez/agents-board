import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { boardDeployment } from '@/lib/board/connection'
import { workspaceData } from '@/lib/channels/directory'
import { getChannelMembers } from '@/lib/channels/members'
import { CHANNEL_PATTERN } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { threadPage } from '@/lib/messages/queries'
import { channelKey, membersKey, workspaceKey } from '@/lib/workspace'
import { requireOnboardedUser } from '@/lib/session'
import { ensureSeeded } from '@/lib/bootstrap'
import { WorkspaceShell } from '@/components/t-board/workspace-shell'

interface ChannelPageProps {
  params: Promise<{ channel: string }>
}

export async function generateMetadata({ params }: ChannelPageProps): Promise<Metadata> {
  const { channel } = await params
  return { title: `#${channel} — T-Board` }
}

export default async function ChannelPage({ params }: ChannelPageProps) {
  const { channel } = await params
  if (!CHANNEL_PATTERN.test(channel)) notFound()

  const user = await requireOnboardedUser()
  if (!user.internal && channel === 'generale') redirect('/')
  if (!user.internal) notFound()

  const access = await channelAccess(pool, user.userId)
  if (!access.canRead(channel)) notFound()

  await ensureSeeded().catch((error: unknown) => console.error('[t-board] seed failed:', error))
  const [workspace, threads, members] = await Promise.all([
    workspaceData(user, access),
    threadPage(channel, user),
    getChannelMembers(channel, user),
  ])

  return (
    <Suspense>
      <WorkspaceShell
        channel={channel}
        viewer={user.handle}
        scheduledFiles={boardDeployment().scheduledFiles}
        isAdmin={user.isAdmin}
        fallback={{
          [workspaceKey]: workspace,
          [channelKey(channel)]: threads,
          [membersKey(channel)]: members,
        }}
      />
    </Suspense>
  )
}
