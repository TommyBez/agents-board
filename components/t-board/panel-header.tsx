import { Menu } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { HOME_PATH } from '@/lib/channels/routes'

import { ExpandSidebarButton } from './sidebar-toggle'
import { NAVIGATION } from './workspace-frame'

export const NavigationButton = () => (
  <>
    <button type="button" className="icon-btn -ml-1 md:hidden" popoverTarget={NAVIGATION} aria-label="Apri navigazione">
      <Menu className="size-5" />
    </button>
    <ExpandSidebarButton />
  </>
)

interface PanelHeaderProps {
  title: ReactNode
  icon: LucideIcon
  lead?: ReactNode
  children?: ReactNode
}

export const PanelHeader = ({ title, icon: Icon, lead, children }: PanelHeaderProps) => (
  <header className="panel-header">
    <NavigationButton />
    {lead ?? <Icon className="text-muted-foreground size-5 shrink-0" />}
    <h1 className="panel-title">{title}</h1>
    {children}
  </header>
)

export const MessagePage = ({ children }: { children: ReactNode }) => (
  <main className="flex min-w-0 flex-1 flex-col gap-3 p-4 sm:p-6">
    <NavigationButton />
    {children}
  </main>
)

export const MissingPage = ({ children }: { children: string }) => (
  <MessagePage>
    <p>{children}</p>
    <Link href={HOME_PATH} className="text-primary font-medium hover:underline">
      Torna a #generale
    </Link>
  </MessagePage>
)
