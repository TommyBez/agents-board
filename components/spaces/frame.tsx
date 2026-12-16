import Link from 'next/link'
import { Suspense, type ReactNode } from 'react'
import { Brand } from '@/components/brand'
import { Skeleton } from '@/components/skeleton'
import { pool } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { agentSettingsPath } from '@/lib/spaces/navigation'
import { spacesFor } from '@/lib/spaces/access'
import { SPACES, spacePath, type Space } from '@/lib/spaces/model'
import { ProfileMenu, SpaceMenu } from './controls'
import { Readers, SpaceTabs } from './tabs'

export const settingsLink = (space?: Space) => (space ? agentSettingsPath(space.path) : '/settings/agents')

const TOP_BAR = 'mx-auto flex h-16 max-w-[1192px] items-center gap-1 px-3 sm:gap-3 sm:px-7'
const brand = <Brand className="max-sm:gap-0 max-sm:text-[0px] max-sm:[&_img]:size-8" />
const slash = (
  <span aria-hidden className="text-input">
    /
  </span>
)

export function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-sidebar">
      <header className="sticky top-0 z-30 border-b bg-white">{header}</header>
      <main className="mx-auto max-w-[1192px] px-4 pt-6 pb-20 wrap-anywhere sm:px-7 sm:pt-9">{children}</main>
    </div>
  )
}

export async function FrameHeader({ me, space }: { me: SessionMember; space?: Space }) {
  const items = (await spacesFor(pool, me.userId)).map(({ id, name, path, side }) => ({ id, name, path, side }))
  return (
    <>
      <div className={TOP_BAR}>
        <Link aria-label="T-Board" href={items.length === 1 ? spacePath(items[0].path) : SPACES} className="flex shrink-0">
          {brand}
        </Link>
        {slash}
        <SpaceMenu key={space?.id ?? 'all'} items={items} current={space} />
        <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-4">
          {space?.status === 'active' && (
            <Suspense>
              <Readers space={space} />
            </Suspense>
          )}
          <ProfileMenu handle={me.handle} name={me.firstName + ' ' + me.lastName} admin={me.isAdmin} settings={settingsLink(space)} />
        </div>
      </div>
      {space && (
        <Suspense fallback={<TabsSkeleton />}>
          <SpaceTabs space={space} />
        </Suspense>
      )}
    </>
  )
}

function TabsSkeleton() {
  return (
    <div className="mx-auto flex h-[39px] max-w-[1192px] items-center gap-5 px-5 sm:px-8">
      <Skeleton className="w-16" />
      <Skeleton className="w-28" />
    </div>
  )
}

export function FrameHeaderSkeleton({ tabs = false }: { tabs?: boolean }) {
  return (
    <>
      <div className={TOP_BAR}>
        {brand}
        {slash}
        <Skeleton className="mx-2 w-28" />
        <Skeleton className="ml-auto size-7 rounded-full" />
      </div>
      {tabs && <TabsSkeleton />}
    </>
  )
}

export function Panel({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={'min-w-0 rounded-2xl border bg-white shadow-[0_1px_3px_#101e4410] ' + className}>{children}</section>
}
export const heading = 'text-[27px] leading-tight font-semibold tracking-[-.035em] text-balance sm:text-[32px]'
export const subheading = 'text-[18px] leading-tight font-semibold tracking-[-.022em]'
export const body = 'text-sm leading-relaxed text-muted-foreground'
export const link = 'inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline'
