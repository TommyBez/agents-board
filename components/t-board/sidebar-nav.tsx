'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useState } from 'react'
import type { ComponentProps, ReactNode } from 'react'

import { within } from './destinations'
import { NAVIGATION } from './workspace-frame'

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

interface NavLinkProps {
  href: string
  className: string
  title?: string
  intent?: boolean
  exact?: boolean
  children: ReactNode
}

export const NavLink = ({ intent, exact, ...link }: NavLinkProps) => (
  <Suspense fallback={<Link {...link} />}>
    <ActiveLink intent={intent} exact={exact} {...link} />
  </Suspense>
)

const ActiveLink = ({ intent = false, exact = false, ...link }: NavLinkProps) => {
  const pathname = usePathname()
  const active = exact ? pathname === link.href : within(pathname, link.href)
  const Anchor = intent ? IntentLink : Link
  return <Anchor {...link} aria-current={active ? 'page' : undefined} onNavigate={closeNavigation} />
}
