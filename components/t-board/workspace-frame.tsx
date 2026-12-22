import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const NAVIGATION = 'sidebar'
export const SIDEBAR_STORAGE = 'sidebar'

export const SidebarStateScript = () => (
  <script>
    {`try{if(localStorage.getItem('${SIDEBAR_STORAGE}')==='collapsed'){document.documentElement.dataset.sidebar='collapsed'}}catch{}`}
  </script>
)

export const WorkspaceFrame = ({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) => (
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
        {sidebar}
      </div>
    </nav>
    {children}
  </div>
)

export const SidebarHeader = ({ children }: { children: ReactNode }) => (
  <div className="flex h-[68px] shrink-0 items-center justify-between px-5">{children}</div>
)
