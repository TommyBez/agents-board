'use client'

import Link from 'next/link'
import { useSearchParams, useSelectedLayoutSegment } from 'next/navigation'

import { spaceState } from '@/lib/spaces/model'
import type { Space } from '@/lib/spaces/model'
import { accessPath, parseSpaceQuery, peoplePath, spacePath } from '@/lib/spaces/routes'

import { TABS_BAR } from './layouts'

export const SpaceTabs = ({ space }: { space: Space }) => {
  const segment = useSelectedLayoutSegment()
  const query = parseSpaceQuery(Object.fromEntries(useSearchParams()))
  const people = segment === 'persone'
  const access = segment === 'accessi'
  const preview = !access && space.manager && query.preview
  const active = space.status === 'active'
  return (
    <nav aria-label="Spazio" className={TABS_BAR}>
      {active && (
        <>
          <Link className="tab" aria-current={people || access ? undefined : 'page'} href={spacePath(space.path, { preview })}>
            Richieste
          </Link>
          <Link className="tab" aria-current={people ? 'page' : undefined} href={peoplePath(space.path, preview)}>
            Persone e agenti
          </Link>
        </>
      )}
      {!preview && space.manager && (
        <Link className="tab" aria-current={access ? 'page' : undefined} href={accessPath(space.path)}>
          Accessi
        </Link>
      )}
      {!active && (
        <span className="text-muted-foreground ml-auto hidden max-w-[42%] truncate pb-1 text-[13px] md:block">
          {spaceState[space.status]}
        </span>
      )}
    </nav>
  )
}
