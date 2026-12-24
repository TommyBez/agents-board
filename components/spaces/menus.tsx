'use client'

import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { Check, ChevronDown, ChevronsUpDown, LayoutGrid, LockKeyhole, Mail } from 'lucide-react'
import Link from 'next/link'

import { AccountPopover } from '@/components/account/account-popover'
import { Avatar } from '@/components/ui/avatar'
import { useMenu } from '@/components/use-menu'
import { spaceEntry } from '@/lib/channels/routes'
import { isShared } from '@/lib/spaces/identity'
import { invitationsWaiting, spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { SPACES } from '@/lib/spaces/routes'

interface SpaceMenuProps {
  items: SpaceOption[]
  current?: SpaceOption
  invitations: number
}

export const SpaceMenu = ({ items, current, invitations }: SpaceMenuProps) => {
  const menu = useMenu()
  return (
    <Popover {...menu.popover}>
      <PopoverTrigger className="hover:bg-muted flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold">
        <span className="sr-only">Cambia spazio</span>
        <span className="truncate">{current ? spaceTitle(current) : 'Spazi'}</span>
        {invitations > 0 && (
          <span className="bg-primary size-2 shrink-0 rounded-full">
            <span className="sr-only">{invitationsWaiting(invitations)}</span>
          </span>
        )}
        <ChevronsUpDown size={15} aria-hidden className="text-muted-foreground shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        className="menu surface max-h-[75dvh] w-[min(90vw,290px)] overflow-y-auto"
        side="bottom"
        align="start"
        sideOffset={6}
        aria-label="I tuoi spazi"
      >
        {invitations > 0 && (
          <Link href={SPACES} className="menu-item text-primary font-medium" onClick={menu.handleClose}>
            <Mail />
            {invitationsWaiting(invitations)}
          </Link>
        )}
        <Link href={SPACES} className="menu-item" onClick={menu.handleClose}>
          <LayoutGrid />
          Tutti gli spazi
        </Link>
        {items.map((item) => (
          <Link className="menu-item" key={item.id} href={spaceEntry(item)} onClick={menu.handleClose}>
            {isShared(item) ? <span className="bg-primary/70 size-2.5 shrink-0 rounded-full" /> : <LockKeyhole />}
            <span className="min-w-0 flex-1 truncate">{spaceTitle(item)}</span>
            {current?.id === item.id && <Check />}
          </Link>
        ))}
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
