import Link from 'next/link'
import type { ReactNode } from 'react'
import { UsersRound } from 'lucide-react'
import { Brand } from '@/components/brand'
import { pool } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { agentSettingsPath } from '@/lib/spaces/navigation'
import { spacesFor } from '@/lib/spaces/access'
import { spacePath, spaceState, type Space } from '@/lib/spaces/model'
import { ProfileMenu, SpaceMenu } from './controls'

type View = 'inbox' | 'people' | 'access'
export const settingsLink = (space?: Space) => (space ? agentSettingsPath(space.path) : '/settings/agents')

export async function Frame({
  me,
  space,
  view,
  children,
  preview = false,
}: {
  me: SessionMember
  space?: Space
  view?: View
  children: ReactNode
  preview?: boolean
}) {
  const items = (await spacesFor(pool, me.userId)).map(({ id, name, path, side }) => ({ id, name, path, side }))
  const url = space && spacePath(space.path)
  const active = space?.status === 'active'
  const peopleUrl = url + '?vista=persone' + (preview ? '&anteprima=1' : '')
  return (
    <div className="min-h-dvh bg-sidebar">
      <header className="sticky top-0 z-30 border-b bg-white">
        <div className="mx-auto flex h-16 max-w-[1192px] items-center gap-1 px-3 sm:gap-3 sm:px-7">
          <Link aria-label="T-Board" href="/" className="shrink-0">
            <Brand className="max-sm:gap-0 max-sm:text-[0px] max-sm:[&_img]:size-8" />
          </Link>
          <span aria-hidden className="text-input">
            /
          </span>
          <SpaceMenu key={space?.id ?? 'all'} items={items} current={space} />
          <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-4">
            {space && active && (
              <Link
                aria-label="Chi può leggere"
                className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-muted"
                href={peopleUrl}
              >
                <UsersRound size={17} aria-hidden className="text-primary" />
                <span className="hidden sm:block">Chi può leggere</span>
              </Link>
            )}
            <ProfileMenu handle={me.handle} name={me.firstName + ' ' + me.lastName} admin={me.isAdmin} settings={settingsLink(space)} />
          </div>
        </div>
        {space && (
          <nav aria-label="Spazio" className="mx-auto flex max-w-[1192px] items-center gap-3 px-4 sm:gap-6 sm:px-7">
            {active && (
              <>
                <Link className="tab" aria-current={view === 'inbox' ? 'page' : undefined} href={url! + (preview ? '?anteprima=1' : '')}>
                  Richieste
                </Link>
                <Link className="tab" aria-current={view === 'people' ? 'page' : undefined} href={peopleUrl}>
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
              {active ? (space.side === 'client' ? 'Spazio condiviso' : 'Condiviso con ' + space.name) : spaceState[space.status]}
            </span>
          </nav>
        )}
      </header>
      <main className="mx-auto max-w-[1192px] px-4 pt-6 pb-20 wrap-anywhere sm:px-7 sm:pt-9">{children}</main>
    </div>
  )
}
export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'min-w-0 rounded-2xl border bg-white shadow-[0_1px_3px_#101e4410] ' + className}>{children}</section>
}
export const heading = 'text-[27px] leading-tight font-semibold tracking-[-.035em] text-balance sm:text-[32px]'
export const subheading = 'text-[18px] leading-tight font-semibold tracking-[-.022em]'
export const body = 'text-sm leading-relaxed text-muted-foreground'
export const link = 'inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline'
