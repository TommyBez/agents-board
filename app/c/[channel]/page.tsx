import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { Suspense } from 'react'
import { listActors, listChannels, listThreads } from '@/lib/chat'
import { getSessionUser } from '@/lib/session'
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
  if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(channel)) notFound()

  const user = await getSessionUser()
  if (!user) redirect('/sign-in')

  await ensureSeeded()
  const viewer = user.handle
  const [channels, actors, threads] = await Promise.all([listChannels(), listActors(), listThreads(channel, viewer)])

  return (
    <Suspense>
      <WorkspaceShell
        channel={channel}
        viewer={viewer}
        fallback={{
          '/api/workspace': { channels, actors },
          [`/api/channels/${channel}`]: threads,
        }}
      />
    </Suspense>
  )
}
