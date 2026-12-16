'use client'

import Link from 'next/link'
import { usePathname, useSearchParams } from 'next/navigation'
import { UsersRound } from 'lucide-react'
import { spacePath, spaceState, type Space } from '@/lib/spaces/model'

function useSpaceRoute(space: Space) {
  const query = useSearchParams()
  const url = spacePath(space.path)
  const access = usePathname() === url + '/accessi'
  const preview = !access && space.manager && query.get('anteprima') === '1'
  return {
    url,
    preview,
    people: url + '?vista=persone' + (preview ? '&anteprima=1' : ''),
    view: access ? 'access' : query.get('vista') === 'persone' ? 'people' : 'inbox',
  }
}

export function Readers({ space }: { space: Space }) {
  return (
    <Link
      aria-label="Chi può leggere"
      className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted"
      href={useSpaceRoute(space).people}
    >
      <UsersRound size={17} aria-hidden className="text-primary" />
      <span className="hidden sm:block">Chi può leggere</span>
    </Link>
  )
}

export function SpaceTabs({ space }: { space: Space }) {
  const { url, people, preview, view } = useSpaceRoute(space)
  const active = space.status === 'active'
  return (
    <nav aria-label="Spazio" className="mx-auto flex max-w-[1192px] items-center gap-3 px-4 sm:gap-6 sm:px-7">
      {active && (
        <>
          <Link className="tab" aria-current={view === 'inbox' ? 'page' : undefined} href={url + (preview ? '?anteprima=1' : '')}>
            Richieste
          </Link>
          <Link className="tab" aria-current={view === 'people' ? 'page' : undefined} href={people}>
            Persone e agenti
          </Link>
        </>
      )}
      {!preview && space.manager && (
        <Link className="tab" aria-current={view === 'access' ? 'page' : undefined} href={url + '/accessi'}>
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
