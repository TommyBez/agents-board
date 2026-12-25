'use client'

import { PanelLeftClose, PanelLeftOpen } from 'lucide-react'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useState } from 'react'
import type { ComponentProps } from 'react'

import { Button } from '@/components/ui/button'

import { NAVIGATION, SIDEBAR_STORAGE } from './workspace-frame'

export const closeNavigation = () => {
  document.querySelector<HTMLElement>(`#${NAVIGATION}`)?.togglePopover(false)
}

export const IntentLink = (props: Omit<ComponentProps<typeof Link>, 'prefetch'>) => {
  const [intent, setIntent] = useState(false)
  const show = () => {
    setIntent(true)
  }
  return <Link {...props} prefetch={intent ? true : 'auto'} onPointerEnter={show} onFocus={show} />
}

export const SidebarLink = (props: Omit<ComponentProps<typeof Link>, 'onNavigate'>) => <Link {...props} onNavigate={closeNavigation} />

interface NavLinkProps extends ComponentProps<typeof Link> {
  href: string
  intent?: boolean
}

export const NavLink = ({ intent, ...link }: NavLinkProps) => (
  <Suspense fallback={<Link {...link} />}>
    <ActiveLink intent={intent} {...link} />
  </Suspense>
)

const ActiveLink = ({ intent = false, ...link }: NavLinkProps) => {
  const Anchor = intent ? IntentLink : Link
  const active = `${usePathname()}/`.startsWith(`${link.href}/`)
  return <Anchor {...link} aria-current={active ? 'page' : undefined} onNavigate={closeNavigation} />
}

const showSidebar = (state: 'collapsed' | 'expanded') => () => {
  document.documentElement.dataset.sidebar = state
  localStorage.setItem(SIDEBAR_STORAGE, state)
  document.querySelector<HTMLElement>(state === 'collapsed' ? '[data-sidebar-expand]' : '[data-sidebar-collapse]')?.focus()
}

export const CollapseSidebarButton = () => (
  <Button
    icon={PanelLeftClose}
    data-sidebar-collapse
    className="hidden md:inline-flex"
    title="Comprimi navigazione"
    aria-controls={NAVIGATION}
    onClick={showSidebar('collapsed')}
  />
)

export const ExpandSidebarButton = () => (
  <Button
    icon={PanelLeftOpen}
    data-sidebar-expand
    className="hidden md:invisible md:-ml-2.5 md:inline-flex md:h-0 md:w-0 md:overflow-hidden md:opacity-0 md:transition-[width,height,margin-left,opacity] md:duration-200 md:ease-out md:motion-reduce:transition-none md:[[data-sidebar=collapsed]_&]:visible md:[[data-sidebar=collapsed]_&]:-ml-1 md:[[data-sidebar=collapsed]_&]:h-8 md:[[data-sidebar=collapsed]_&]:w-8 md:[[data-sidebar=collapsed]_&]:opacity-100"
    title="Mostra navigazione"
    aria-controls={NAVIGATION}
    onClick={showSidebar('expanded')}
  />
)
