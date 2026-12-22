'use client'

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'

import { NAVIGATION, SIDEBAR_STORAGE } from './workspace-frame'

const setCollapsed = (collapsed: boolean) => {
  document.documentElement.dataset.sidebar = collapsed ? 'collapsed' : 'expanded'
  localStorage.setItem(SIDEBAR_STORAGE, collapsed ? 'collapsed' : 'expanded')
  document.querySelector<HTMLElement>(collapsed ? '[data-sidebar-expand]' : '[data-sidebar-collapse]')?.focus()
}

export const CollapseSidebarButton = () => (
  <button
    data-sidebar-collapse
    type="button"
    className="icon-btn hidden md:inline-flex"
    aria-label="Comprimi navigazione"
    title="Comprimi navigazione"
    aria-controls={NAVIGATION}
    onClick={() => {
      setCollapsed(true)
    }}
  >
    <PanelLeftClose />
  </button>
)

export const ExpandSidebarButton = () => (
  <button
    data-sidebar-expand
    type="button"
    className="icon-btn hidden md:invisible md:-ml-2.5 md:inline-flex md:h-0 md:w-0 md:overflow-hidden md:opacity-0 md:transition-[width,height,margin-left,opacity] md:duration-200 md:ease-out md:motion-reduce:transition-none md:[[data-sidebar=collapsed]_&]:visible md:[[data-sidebar=collapsed]_&]:-ml-1 md:[[data-sidebar=collapsed]_&]:h-8 md:[[data-sidebar=collapsed]_&]:w-8 md:[[data-sidebar=collapsed]_&]:opacity-100"
    aria-label="Mostra navigazione"
    title="Mostra navigazione"
    aria-controls={NAVIGATION}
    onClick={() => {
      setCollapsed(false)
    }}
  >
    <PanelLeftOpen />
  </button>
)
