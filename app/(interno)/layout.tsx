import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Sidebar } from '@/components/t-board/sidebar'
import { WorkspaceData } from '@/components/t-board/workspace-data'
import { WorkspaceFrame } from '@/components/t-board/workspace-frame'
import { boardDeployment } from '@/lib/board/connection'

import { directory, viewerActor, workspaceSession } from './workspace'

const InternalGate = async () => await workspaceSession().then(() => null)

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceData data={{ directory: directory(), viewer: viewerActor(), scheduledFiles: boardDeployment().scheduledFiles }}>
      <WorkspaceFrame sidebar={<Sidebar />}>
        <Suspense fallback={null}>
          <InternalGate />
        </Suspense>
        {children}
      </WorkspaceFrame>
    </WorkspaceData>
  )
}
