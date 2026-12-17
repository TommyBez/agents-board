'use client'

import Link from 'next/link'
import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { Check, ChevronDown, ChevronsUpDown, LayoutGrid, LockKeyhole } from 'lucide-react'
import { AccountPopover } from '@/components/account/account-popover'
import { Avatar } from '@/components/ui/avatar'
import { useMenu } from '@/components/use-menu'
import { spaceEntry } from '@/lib/channels/routes'
import { isShared } from '@/lib/spaces/identity'
import { spaceTitle, type SpaceOption } from '@/lib/spaces/model'
import { SPACES } from '@/lib/spaces/routes'

export function SpaceMenu({ items, current }: { items: SpaceOption[]; current?: SpaceOption }) {
  const menu = useMenu()
  return (
    <Popover {...menu.popover}>
      <PopoverTrigger className="flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold hover:bg-muted">
        <span className="sr-only">Cambia spazio</span>
        <span className="truncate">{current ? spaceTitle(current) : 'Spazi'}</span>
        <ChevronsUpDown size={15} aria-hidden className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent
        className="menu surface max-h-[75dvh] w-[min(90vw,290px)] overflow-y-auto"
        side="bottom"
        align="start"
        sideOffset={6}
        aria-label="I tuoi spazi"
      >
        <Link href={SPACES} className="menu-item" onClick={menu.close}>
          <LayoutGrid />
          Tutti gli spazi
        </Link>
        {items.map((item) => (
          <Link className="menu-item" key={item.id} href={spaceEntry(item)} onClick={menu.close}>
            {isShared(item) ? <span className="size-2.5 shrink-0 rounded-full bg-primary/70" /> : <LockKeyhole />}
            <span className="min-w-0 flex-1 truncate">{spaceTitle(item)}</span>
            {current?.id === item.id && <Check />}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  )
}

export function ProfileMenu({ handle, name, admin, settings }: { handle: string; name: string; admin: boolean; settings: string }) {
  return (
    <AccountPopover
      handle={handle}
      isAdmin={admin}
      agentsHref={settings}
      side="bottom"
      align="end"
      trigger={
        <PopoverTrigger className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl pl-1.5 pr-1 hover:bg-muted" aria-label="Menu account">
          <Avatar name={name} kind="human" handle={handle} size="sm" />
          <ChevronDown size={14} className="hidden sm:block" aria-hidden />
        </PopoverTrigger>
      }
    />
  )
}
