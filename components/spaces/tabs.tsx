'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { UsersRound } from 'lucide-react'
import { spaceState, type Space } from '@/lib/spaces/model'
import { accessPath, parseSpaceView, peoplePath, spacePath } from '@/lib/spaces/routes'
import { TABS_BAR } from './layouts'

function useSpaceRoute(space: Space) {
  const shown = parseSpaceView(Object.fromEntries(useSearchParams()))
  const access = usePathname() === accessPath(space.path)
  return { preview: !access && space.manager && shown.preview, view: access ? 'access' : shown.kind === 'people' ? 'people' : 'inbox' }
}

export function Readers({ space }: { space: Space }) {
  return (
    <Link
      aria-label="Chi può leggere"
      className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted"
      href={peoplePath(space.path, useSpaceRoute(space).preview)}
    >
      <UsersRound size={17} aria-hidden className="text-primary" />
      <span className="hidden sm:block">Chi può leggere</span>
    </Link>
  )
}

export function SpaceTabs({ space }: { space: Space }) {
  const { preview, view } = useSpaceRoute(space)
  const active = space.status === 'active'
  return (
    <nav aria-label="Spazio" className={TABS_BAR}>
      {active && (
        <>
          <Link className="tab" aria-current={view === 'inbox' ? 'page' : undefined} href={spacePath(space.path, { preview })}>
            Richieste
          </Link>
          <Link className="tab" aria-current={view === 'people' ? 'page' : undefined} href={peoplePath(space.path, preview)}>
            Persone e agenti
          </Link>
        </>
      )}
      {!preview && space.manager && (
        <Link className="tab" aria-current={view === 'access' ? 'page' : undefined} href={accessPath(space.path)}>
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
