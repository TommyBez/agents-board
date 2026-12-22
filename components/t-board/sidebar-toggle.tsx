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
    className="icon-btn -ml-1 hidden md:[[data-sidebar=collapsed]_&]:inline-flex"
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
