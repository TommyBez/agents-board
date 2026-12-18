import Link from 'next/link'
import type { ReactNode } from 'react'
import { Menu, X, type LucideIcon } from 'lucide-react'
import { PAGES } from './destinations'
import { NAVIGATION } from './workspace-frame'

export function MenuButton() {
  return (
    <button type="button" className="icon-btn -ml-1 md:hidden" popoverTarget={NAVIGATION} aria-label="Apri navigazione">
      <Menu className="size-5" />
    </button>
  )
}

interface PanelHeaderProps {
  title: ReactNode
  icon: LucideIcon
  lead?: ReactNode
  children?: ReactNode
}

export function PanelHeader({ title, icon: Icon, lead, children }: PanelHeaderProps) {
  return (
    <header className="panel-header">
      <MenuButton />
      {lead ?? <Icon className="size-5 shrink-0 text-muted-foreground" />}
      <h1 className="panel-title">{title}</h1>
      {children}
    </header>
  )
}

export function PageHeader({ page }: { page: keyof typeof PAGES }) {
  return <PanelHeader {...PAGES[page]} />
}

export function CloseLink({ href }: { href: string }) {
  return (
    <Link href={href} replace scroll={false} className="icon-btn" aria-label="Chiudi conversazione" title="Chiudi (Esc)">
      <X className="size-[18px]" />
    </Link>
  )
}
