'use client'

import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { Check, ChevronDown, ChevronsUpDown, LayoutGrid, Mail, UsersRound } from 'lucide-react'
import Link from 'next/link'
import type { ReactNode } from 'react'

import { AccountPopover } from '@/components/account/account-popover'
import { closeNavigation } from '@/components/t-board/sidebar-nav'
import { Avatar } from '@/components/ui/avatar'
import { useMenu } from '@/components/use-menu'
import { invitationsWaiting, spaceState, spaceTitle } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { spaceEntry, SPACES } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

export type SpaceMenuItem = Pick<Space, 'id' | 'name' | 'path' | 'status'> & { unread: ReactNode }

interface SpaceMenuProps {
  items: SpaceMenuItem[]
  current?: Pick<Space, 'id' | 'name'>
  news: ReactNode
  invitations: number
  className: string
}

export const SpaceMenu = ({ items, current, news, invitations, className }: SpaceMenuProps) => {
  const menu = useMenu()
  const leaving = { onClick: menu.handleClose, onNavigate: closeNavigation }
  return (
    <Popover {...menu.popover}>
      <PopoverTrigger className={cn('flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold', className)}>
        <span className="sr-only">Cambia spazio</span>
        <span className="truncate">{current ? spaceTitle(current) : 'Spazi'}</span>
        {news}
        <ChevronsUpDown size={15} aria-hidden className="text-muted-foreground ml-auto shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        className="menu surface max-h-[75dvh] w-[min(80vw,290px)] overflow-y-auto"
        side="bottom"
        align="start"
        sideOffset={6}
        aria-label="I tuoi spazi"
      >
        <Link href={SPACES} className="menu-item" {...leaving}>
          <LayoutGrid />
          Tutti gli spazi
        </Link>
        {items.map((item) => {
          const active = current?.id === item.id
          return (
            <Link className="menu-item" key={item.id} href={spaceEntry(item)} aria-current={active ? 'true' : undefined} {...leaving}>
              <UsersRound />
              <span className="min-w-0 flex-1 truncate">{spaceTitle(item)}</span>
              {item.status !== 'active' && <span className="text-muted-foreground text-xs">{spaceState[item.status]}</span>}
              {item.unread}
              {active && <Check />}
            </Link>
          )
        })}
        {invitations > 0 && (
          <Link href={SPACES} className="menu-item text-primary mt-1 border-t font-medium" {...leaving}>
            <Mail />
            {invitationsWaiting(invitations)}
          </Link>
        )}
      </PopoverContent>
    </Popover>
  )
}

export const ProfileMenu = ({ handle, name, admin, settings }: { handle: string; name: string; admin: boolean; settings: string }) => (
  <AccountPopover
    handle={handle}
    isAdmin={admin}
    agentsHref={settings}
    side="bottom"
    align="end"
    trigger={
      <PopoverTrigger
        className="hover:bg-muted flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl pr-1 pl-1.5"
        aria-label="Menu account"
      >
        <Avatar name={name} kind="human" handle={handle} size="sm" />
        <ChevronDown size={14} className="hidden sm:block" aria-hidden />
      </PopoverTrigger>
    }
  />
)
