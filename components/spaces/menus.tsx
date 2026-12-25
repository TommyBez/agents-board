'use client'

import { Popover, PopoverContent, PopoverTrigger } from '@ui-sdk/react/popover'
import { Check, ChevronsUpDown, LayoutGrid, LockKeyhole } from 'lucide-react'
import Link from 'next/link'

import { useDialog } from '@/components/ui/dialog'
import { spaceEntry } from '@/lib/channels/routes'
import { isShared } from '@/lib/spaces/identity'
import { spaceTitle } from '@/lib/spaces/model'
import type { SpaceOption } from '@/lib/spaces/model'
import { SPACES } from '@/lib/spaces/routes'

export const SpaceMenu = ({ items, current }: { items: SpaceOption[]; current?: SpaceOption }) => {
  const { popover, handleClose } = useDialog()
  return (
    <Popover {...popover}>
      <PopoverTrigger className="hover:bg-muted flex min-h-10 min-w-0 items-center gap-1.5 rounded-lg px-2 text-sm font-semibold">
        <span className="sr-only">Cambia spazio</span>
        <span className="truncate">{current ? spaceTitle(current) : 'Spazi'}</span>
        <ChevronsUpDown size={15} aria-hidden className="text-muted-foreground shrink-0" />
      </PopoverTrigger>
      <PopoverContent
        className="menu surface max-h-[75dvh] w-[min(90vw,290px)] overflow-y-auto"
        side="bottom"
        align="start"
        sideOffset={6}
        aria-label="I tuoi spazi"
      >
        <Link href={SPACES} className="menu-item" onClick={handleClose}>
          <LayoutGrid />
          Tutti gli spazi
        </Link>
        {items.map((item) => (
          <Link className="menu-item" key={item.id} href={spaceEntry(item)} onClick={handleClose}>
            {isShared(item) ? <span className="bg-primary/70 size-2.5 shrink-0 rounded-full" /> : <LockKeyhole />}
            <span className="min-w-0 flex-1 truncate">{spaceTitle(item)}</span>
            {current?.id === item.id && <Check />}
          </Link>
        ))}
      </PopoverContent>
    </Popover>
  )
}
