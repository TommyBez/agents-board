import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Sidebar } from '@/components/t-board/sidebar'
import { WorkspaceData } from '@/components/t-board/workspace-data'
import { NAVIGATION } from '@/components/t-board/workspace-frame'
import { boardDeployment } from '@/lib/board/connection'
import { cn } from '@/lib/utils'

import { directory, viewerActor, workspaceSession } from './workspace'

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <WorkspaceData data={{ directory: directory(), viewer: viewerActor(), scheduledFiles: boardDeployment().scheduledFiles }}>
      <div className="bg-background flex h-dvh min-h-0 overflow-hidden">
        <nav
          id={NAVIGATION}
          popover="auto"
          aria-label="Navigazione"
          className={cn(
            'bg-sidebar inset-y-0 left-0 h-dvh w-[min(88vw,320px)] flex-col overflow-visible text-inherit',
            'backdrop:bg-[#11162c]/30 open:flex md:relative md:flex md:h-auto md:w-[226px] md:shrink-0 md:overflow-hidden xl:w-[248px]',
            'md:transition-[width] md:duration-200 md:ease-out md:motion-reduce:transition-none',
            'md:[[data-sidebar=collapsed]_&]:w-0'
          )}
        >
          <div
            className={cn(
              'border-sidebar-border flex h-full min-w-0 flex-col border-r md:absolute md:inset-y-0 md:right-0 md:w-[226px] xl:w-[248px]',
              'md:transition-[visibility] md:duration-0 md:motion-reduce:transition-none',
              'md:[[data-sidebar=collapsed]_&]:invisible md:[[data-sidebar=collapsed]_&]:delay-200'
            )}
          >
            <Sidebar />
          </div>
        </nav>
        <Suspense fallback={null}>{workspaceSession().then(() => null)}</Suspense>
        {children}
      </div>
    </WorkspaceData>
  )
}
