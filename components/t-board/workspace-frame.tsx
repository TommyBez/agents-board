import type { ReactNode } from 'react'

interface WorkspaceFrameProps {
  sidebar: ReactNode
  main: ReactNode
  panel?: ReactNode
}

export function WorkspaceFrame({ sidebar, main, panel }: WorkspaceFrameProps) {
  return (
    <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
      <nav
        className="hidden w-[226px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar md:flex xl:w-[248px]"
        aria-label="Workspace"
      >
        {sidebar}
      </nav>
      <main className={`min-w-0 flex-1 flex-col ${panel ? 'hidden lg:flex' : 'flex'}`}>{main}</main>
      {panel}
    </div>
  )
}

export function SidebarHeader({ children }: { children: ReactNode }) {
  return <div className="flex h-[68px] shrink-0 items-center justify-between px-5">{children}</div>
}
