'use client'

import { UsersRound } from 'lucide-react'
import Link from 'next/link'
import { useSearchParams, useSelectedLayoutSegment } from 'next/navigation'

import { spaceState } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { accessPath, isPreview, peoplePath, spacePath } from '@/lib/spaces/routes'

import { TABS_BAR } from './layouts'

const TAB = { persone: 'people', accessi: 'access' } as const

const useSpaceTab = (space: Space) => {
  const segment = useSelectedLayoutSegment()
  const query = Object.fromEntries(useSearchParams())
  const tab = segment === 'persone' || segment === 'accessi' ? TAB[segment] : 'requests'
  const preview = tab !== 'access' && space.manager && isPreview(query)
  return { preview, tab }
}

export const Readers = ({ space }: { space: Space }) => (
  <Link
    aria-label="Chi può leggere"
    className="hover:bg-muted flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium"
    href={peoplePath(space.path, useSpaceTab(space).preview)}
  >
    <UsersRound size={17} aria-hidden className="text-primary" />
    <span className="hidden sm:block">Chi può leggere</span>
  </Link>
)

export const SpaceTabs = ({ space }: { space: Space }) => {
  const { preview, tab } = useSpaceTab(space)
  const active = space.status === 'active'
  const audience = space.side === 'client' || preview ? 'Spazio condiviso' : `Condiviso con ${space.name}`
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
      <span className="text-muted-foreground ml-auto hidden max-w-[42%] truncate pb-1 text-[13px] md:block">
        {active ? audience : spaceState[space.status]}
      </span>
    </nav>
  )
}
