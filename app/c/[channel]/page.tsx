import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { WorkspaceSeed } from '@/components/t-board/workspace-seed'
import { ensureSeeded } from '@/lib/bootstrap'
import { getChannelMembers } from '@/lib/channels/members'
import { CHANNEL_PATTERN, HOME_CHANNEL } from '@/lib/channels/policy'
import { channelAccess } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { threadPage } from '@/lib/messages/queries'
import { requireOnboardedUser, type SessionMember } from '@/lib/session'
import { channelKey, membersKey } from '@/lib/workspace'

interface ChannelPageProps {
  params: Promise<{ channel: string }>
}

export async function generateMetadata({ params }: ChannelPageProps): Promise<Metadata> {
  const { channel } = await params
  return { title: `#${channel} — T-Board` }
}

interface ChannelDataProps {
  channel: string
  user: SessionMember
}

async function Threads({ channel, user }: ChannelDataProps) {
  await ensureSeeded().catch((error: unknown) => console.error('[t-board] seed failed:', error))
  return <WorkspaceSeed data={{ [channelKey(channel)]: await threadPage(channel, user) }} />
}

async function Members({ channel, user }: ChannelDataProps) {
  return <WorkspaceSeed data={{ [membersKey(channel)]: await getChannelMembers(channel, user) }} />
}

async function Channel({ params }: ChannelPageProps) {
  const { channel } = await params
  if (!CHANNEL_PATTERN.test(channel)) notFound()
  const user = await requireOnboardedUser()
  if (!user.internal && channel === HOME_CHANNEL) redirect('/')
  if (!user.internal) notFound()
  const access = await channelAccess(pool, user.userId)
  if (!access.canRead(channel)) notFound()
  return (
    <>
      <Suspense fallback={null}>
        <Threads channel={channel} user={user} />
      </Suspense>
      <Suspense fallback={null}>
        <Members channel={channel} user={user} />
      </Suspense>
    </>
  )
}

export default function ChannelPage({ params }: ChannelPageProps) {
  return (
    <Suspense fallback={null}>
      <Channel params={params} />
    </Suspense>
  )
}
