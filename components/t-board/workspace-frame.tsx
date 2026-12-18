import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export const NAVIGATION = 'sidebar'

export function WorkspaceFrame({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
      <nav
        id={NAVIGATION}
        popover="auto"
        aria-label="Navigazione"
        className={cn(
          'inset-y-0 left-0 h-dvh w-[min(88vw,320px)] flex-col overflow-visible border-r border-sidebar-border bg-sidebar text-inherit',
          'backdrop:bg-[#11162c]/30 open:flex md:static md:flex md:h-auto md:w-[226px] md:shrink-0 xl:w-[248px]',
        )}
      >
        {sidebar}
      </nav>
      {children}
    </div>
  )
}

export function SidebarHeader({ children }: { children: ReactNode }) {
  return <div className="flex h-[68px] shrink-0 items-center justify-between px-5">{children}</div>
}
