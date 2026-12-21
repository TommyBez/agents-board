import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Sidebar } from '@/components/t-board/sidebar'
import { WorkspaceFrame } from '@/components/t-board/workspace-frame'

import { workspaceSession } from './workspace'

const InternalGate = async () => await workspaceSession().then(() => null)

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceFrame sidebar={<Sidebar />}>
      <Suspense fallback={null}>
        <InternalGate />
      </Suspense>
      {children}
    </WorkspaceFrame>
  )
}
