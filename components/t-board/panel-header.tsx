import { Menu, X } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { PAGES } from './destinations'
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

export const PageHeader = ({ page }: { page: keyof typeof PAGES }) => <PanelHeader {...PAGES[page]} />

export const CloseLink = ({ href }: { href: string }) => (
  <Link href={href} replace scroll={false} className="icon-btn" aria-label="Chiudi conversazione" title="Chiudi (Esc)">
    <X className="size-[18px]" />
  </Link>
)
