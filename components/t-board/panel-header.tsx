'use client'

import type { ReactNode } from 'react'
import { Menu } from 'lucide-react'
import { PAGES, type PageView } from './navigation'
import { useOverlays } from './overlays'

export function MenuButton() {
  const { showNav } = useOverlays()
  return (
    <button type="button" className="icon-btn -ml-1 md:hidden" onClick={showNav} aria-label="Apri navigazione">
      <Menu className="size-5" />
    </button>
  )
}

interface PanelHeaderProps {
  view: PageView
  lead?: ReactNode
  title?: ReactNode
  children?: ReactNode
}

export function PanelHeader({ view, lead, title, children }: PanelHeaderProps) {
  const { title: name, icon: Icon } = PAGES[view]
  return (
    <header className="panel-header">
      <MenuButton />
      {lead ?? <Icon className="size-5 shrink-0 text-muted-foreground" />}
      <h1 className="panel-title">{title ?? name}</h1>
      {children}
    </header>
  )
}
