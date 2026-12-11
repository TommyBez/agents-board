import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { after } from 'next/server'
import { Suspense } from 'react'
import { listActors, listChannels, listThreads } from '@/lib/chat'
import { requireOnboardedUser } from '@/lib/session'
import { canAccessChannel, getChannelMembers } from '@/lib/channel-access'
import { ensureSeeded } from '@/lib/seed'
import { backfillBoardActors } from '@/lib/board-actors'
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
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)) notFound()

  const user = await requireOnboardedUser()

  if (!(await canAccessChannel(channel, user.userId))) notFound()

  await ensureSeeded()
  // People onboarded before actors were registered at onboarding: make them mentionable (once per process).
  after(backfillBoardActors)
  const viewer = user.handle
  const [channels, actors, threads, members] = await Promise.all([
    listChannels(user.userId),
    listActors(user),
    listThreads(channel, viewer),
    getChannelMembers(channel, user.userId),
  ])

  return (
    <Suspense>
      <WorkspaceShell
        channel={channel}
        viewer={viewer}
        isAdmin={user.isAdmin}
        fallback={{
          '/api/workspace': { channels, actors },
          [`/api/channels/${channel}`]: threads,
          [`/api/channels/${channel}/members`]: members,
        }}
      />
    </Suspense>
  )
}
