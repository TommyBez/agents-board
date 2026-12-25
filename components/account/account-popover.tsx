'use client'

import { Popover, PopoverContent } from '@ui-sdk/react/popover'
import { LogOut } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { useDialog } from '@/components/ui/dialog'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'

import { accountLinks } from './account-links'
import { SignOutButton } from './sign-out-button'

interface AccountPopoverProps {
  handle: string
  isAdmin: boolean
  agentsHref?: string
  trigger: ReactNode
  side: 'top' | 'bottom'
  align: 'start' | 'end'
}

export const AccountPopover = ({ handle, isAdmin, agentsHref, trigger, side, align }: AccountPopoverProps) => {
  const { popover } = useDialog()
  return (
    <Popover {...popover}>
      {trigger}
      <PopoverContent className="menu surface w-56" side={side} align={align} sideOffset={6} aria-label="Account">
        <p className="text-muted-foreground truncate px-2.5 py-2 text-xs">@{handle}</p>
        {accountLinks(isAdmin, agentsHref).map(({ key, href, label, icon: Icon }) => (
          <Link key={key} href={href} className="menu-item">
            <Icon />
            {label}
          </Link>
        ))}
        <hr className="my-1" />
        <SignOutButton className="menu-item" icon={<LogOut />} destination={ACCOUNT_PATHS.signIn} />
      </PopoverContent>
    </Popover>
  )
}
