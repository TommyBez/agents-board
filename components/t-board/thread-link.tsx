'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ComponentProps } from 'react'

import { keptUnread } from './kept-unread'

type ThreadLinkProps = Omit<ComponentProps<typeof Link>, 'href' | 'scroll' | 'onClick'> & { id: string; href: string }

export const ThreadLink = ({ id, href, ...props }: ThreadLinkProps) => {
  const open = usePathname() === href.split('?')[0]
  return (
    <Link
      {...props}
      href={href}
      scroll={false}
      data-thread-link={id}
      aria-current={open ? 'true' : undefined}
      onClick={() => {
        keptUnread.delete(id)
      }}
    />
  )
}
