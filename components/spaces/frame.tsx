import type { ReactNode } from 'react'

import { Brand } from '@/components/brand'
import { Skeleton } from '@/components/skeleton'

export const Frame = ({ header, children }: { header: ReactNode; children: ReactNode }) => (
  <div className="bg-sidebar min-h-dvh">
    <header className="sticky top-0 z-30 border-b bg-white">{header}</header>
    <main className="mx-auto max-w-[1192px] px-4 pt-6 pb-20 wrap-anywhere sm:px-7 sm:pt-9">{children}</main>
  </div>
)

export const TopBar = ({ children }: { children: ReactNode }) => (
  <div className="mx-auto flex h-16 max-w-[1192px] items-center gap-1 px-3 sm:gap-3 sm:px-7">
    <Brand />
    {children}
  </div>
)
export const TopBarSkeleton = () => (
  <TopBar>
    <Skeleton className="ml-auto size-7 rounded-full" />
  </TopBar>
)
