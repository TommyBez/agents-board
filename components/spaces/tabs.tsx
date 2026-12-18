'use client'

import Link from 'next/link'
import { useSearchParams, useSelectedLayoutSegment } from 'next/navigation'
import { UsersRound } from 'lucide-react'
import { spaceState, type Space } from '@/lib/spaces/model'
import { accessPath, isPreview, peoplePath, spacePath } from '@/lib/spaces/routes'
import { TABS_BAR } from './layouts'

const TAB = { persone: 'people', accessi: 'access' } as const

function useSpaceTab(space: Space) {
  const segment = useSelectedLayoutSegment()
  const query = Object.fromEntries(useSearchParams())
  const tab = segment === 'persone' || segment === 'accessi' ? TAB[segment] : 'requests'
  const preview = tab !== 'access' && space.manager && isPreview(query)
  return { preview, tab }
}

export function Readers({ space }: { space: Space }) {
  return (
    <Link
      aria-label="Chi può leggere"
      className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted"
      href={peoplePath(space.path, useSpaceTab(space).preview)}
    >
      <UsersRound size={17} aria-hidden className="text-primary" />
      <span className="hidden sm:block">Chi può leggere</span>
    </Link>
  )
}

export function SpaceTabs({ space }: { space: Space }) {
  const { preview, tab } = useSpaceTab(space)
  const active = space.status === 'active'
  return (
    <nav aria-label="Spazio" className={TABS_BAR}>
      {active && (
        <>
          <Link className="tab" aria-current={tab === 'requests' ? 'page' : undefined} href={spacePath(space.path, { preview })}>
            Richieste
          </Link>
          <Link className="tab" aria-current={tab === 'people' ? 'page' : undefined} href={peoplePath(space.path, preview)}>
            Persone e agenti
          </Link>
        </>
      )}
      {!preview && space.manager && (
        <Link className="tab" aria-current={tab === 'access' ? 'page' : undefined} href={accessPath(space.path)}>
          Accessi
        </Link>
      )}
      <span className="ml-auto hidden max-w-[42%] truncate pb-1 text-[13px] text-muted-foreground md:block">
        {!active
          ? spaceState[space.status]
          : space.side === 'client' || preview
            ? 'Spazio condiviso'
            : 'Condiviso con ' + space.name}
      </span>
    </nav>
  )
}
