'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentProps } from 'react'

type ThreadLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'scroll'> & { id: string; href: string }

export const ThreadLink = ({ id, href, ...props }: ThreadLinkProps) => {
  const open = usePathname() === href.split('?')[0]
  return <Link {...props} href={href} scroll={false} data-thread-link={id} aria-current={open ? 'true' : undefined} />
}
