import Link from 'next/link'
import type { ReactNode } from 'react'
import { Eye } from 'lucide-react'
import { Brand } from '@/components/brand'
import { Skeleton } from '@/components/skeleton'
import { accessPath } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'
import { TABS_BAR } from './layouts'

export function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-sidebar">
      <header className="sticky top-0 z-30 border-b bg-white">{header}</header>
      <main className="mx-auto max-w-[1192px] px-4 pt-6 pb-20 wrap-anywhere sm:px-7 sm:pt-9">{children}</main>
    </div>
  )
}

export function TopBar({ home, children }: { home?: string; children: ReactNode }) {
  const brand = <Brand className="max-sm:gap-0 max-sm:text-[0px] max-sm:[&_img]:size-8" />
  return (
    <div className="mx-auto flex h-16 max-w-[1192px] items-center gap-1 px-3 sm:gap-3 sm:px-7">
      {home ? (
        <Link aria-label="T-Board" href={home} className="flex shrink-0">
          {brand}
        </Link>
      ) : (
        brand
      )}
      <span aria-hidden className="text-input">
        /
      </span>
      {children}
    </div>
  )
}

export function TopBarSkeleton() {
  return (
    <TopBar>
      <Skeleton className="mx-2 w-28" />
      <Skeleton className="ml-auto size-7 rounded-full" />
    </TopBar>
  )
}

export function TabsSkeleton() {
  return (
    <div className={cn(TABS_BAR, 'h-[39px]')}>
      <Skeleton className="mx-1 w-16" />
      <Skeleton className="mx-1 w-28" />
    </div>
  )
}

export function FrameHeaderSkeleton({ tabs = false }: { tabs?: boolean }) {
  return (
    <>
      <TopBarSkeleton />
      {tabs && <TabsSkeleton />}
    </>
  )
}

export function PreviewBanner({ space }: { space: string }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[#222c50] px-4 py-3 text-sm text-white">
      <span className="flex items-center gap-2">
        <Eye size={16} />
        Anteprima cliente · sola lettura
      </span>
      <Link className="font-semibold underline" href={accessPath(space)}>
        Torna agli accessi
      </Link>
    </div>
  )
}
