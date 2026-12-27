import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { PreviewBanner } from '@/components/t-board/preview-banner'
import { Sidebar, SidebarSkeleton } from '@/components/t-board/sidebar'
import { WorkspaceFrame } from '@/components/t-board/workspace-frame'

import { spaceSession } from '../workspace'

const SpaceGate = async ({ space }: { space: string }) => {
  const session = await spaceSession(space)
  return session.preview && <PreviewBanner space={session.space} />
}

export default function WorkspaceLayout({ children, params }: { children: ReactNode; params: Promise<{ space: string }> }) {
  return (
    <WorkspaceFrame
      banner={
        <Suspense fallback={null}>
          {params.then(({ space }) => (
            <SpaceGate space={space} />
          ))}
        </Suspense>
      }
      sidebar={
        <Suspense fallback={<SidebarSkeleton />}>
          {params.then(({ space }) => (
            <Sidebar space={space} />
          ))}
        </Suspense>
      }
    >
      {children}
    </WorkspaceFrame>
  )
}
