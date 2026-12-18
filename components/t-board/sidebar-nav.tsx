'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { Suspense, useState, type ComponentProps, type ReactNode } from 'react'
import { within } from './destinations'
import { NAVIGATION } from './workspace-frame'

export function closeNavigation() {
  document.getElementById(NAVIGATION)?.togglePopover(false)
}

export function IntentLink(props: Omit<ComponentProps<typeof Link>, 'prefetch'>) {
  const [intent, setIntent] = useState(false)
  const show = () => setIntent(true)
  return <Link {...props} prefetch={intent ? true : 'auto'} onPointerEnter={show} onFocus={show} />
}

export function SidebarLink(props: Omit<ComponentProps<typeof Link>, 'onNavigate'>) {
  return <Link {...props} onNavigate={closeNavigation} />
}

interface NavLinkProps {
  href: string
  className: string
  title?: string
  intent?: boolean
  children: ReactNode
}

export function NavLink({ intent, ...link }: NavLinkProps) {
  return (
    <Suspense fallback={<Link {...link} />}>
      <ActiveLink intent={intent} {...link} />
    </Suspense>
  )
}

function ActiveLink({ intent, ...link }: NavLinkProps) {
  const Anchor = intent ? IntentLink : Link
  return <Anchor {...link} aria-current={within(usePathname(), link.href) ? 'page' : undefined} onNavigate={closeNavigation} />
}
