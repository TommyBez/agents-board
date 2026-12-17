import { Suspense, type ReactNode } from 'react'
import { WorkspaceSkeleton } from '@/components/t-board/skeletons'
import { WorkspaceSeed } from '@/components/t-board/workspace-seed'
import { WorkspaceShell } from '@/components/t-board/workspace-shell'
import { boardDeployment } from '@/lib/board/connection'
import { listChannels } from '@/lib/channels/directory'
import { channelAccess, INTERNAL_SCOPE } from '@/lib/channels/visibility'
import { pool } from '@/lib/db'
import { listActors } from '@/lib/people'
import { requireInternalUser } from '@/lib/session'
import type { WorkspaceActor } from '@/lib/types'
import { workspaceKey } from '@/lib/workspace'

async function Channels({ userId, actors }: { userId: string; actors: WorkspaceActor[] }) {
  const channels = await listChannels(await channelAccess(pool, userId, INTERNAL_SCOPE))
  return <WorkspaceSeed at={workspaceKey} data={{ channels, actors }} />
}

async function Workspace({ children }: { children: ReactNode }) {
  const user = await requireInternalUser()
  const actors = await listActors(user)
  return (
    <WorkspaceShell viewer={user.handle} isAdmin={user.isAdmin} scheduledFiles={boardDeployment().scheduledFiles} actors={actors}>
      <Suspense fallback={null}>
        <Channels userId={user.userId} actors={actors} />
      </Suspense>
      {children}
    </WorkspaceShell>
  )
}

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<WorkspaceSkeleton />}>
      <Workspace>{children}</Workspace>
    </Suspense>
  )
}
