'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useState } from 'react'
import type { ComponentProps } from 'react'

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
