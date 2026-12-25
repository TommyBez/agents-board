import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

export const heading = 'text-[27px] leading-tight font-semibold tracking-[-.035em] text-balance sm:text-[32px]'
export const subheading = 'text-[18px] leading-tight font-semibold tracking-[-.022em]'
export const body = 'text-sm leading-relaxed text-muted-foreground'
export const link = 'inline-flex min-h-8 items-center gap-1.5 text-sm font-medium text-primary underline-offset-4 hover:underline'

export const Panel = ({ children, className }: { children: ReactNode; className?: string }) => (
  <section className={cn('min-w-0 rounded-2xl border bg-white shadow-[0_1px_3px_#101e4410]', className)}>{children}</section>
)

export const REQUEST_ROW = 'flex items-start gap-3 px-4 py-[18px] sm:px-6'
export const SPACE_ROW = 'flex min-h-20 items-center gap-3 px-5 py-4'
export const PERSON_ROW = 'p-5'
export const PARTICIPANT_ROW = 'p-5 sm:p-6'
export const CONVERSATION = 'p-5 sm:p-6'
export const TOOLBAR = 'border-b p-4 sm:px-5'
export const TABS_BAR = 'mx-auto flex max-w-[1192px] items-center gap-3 px-4 sm:gap-6 sm:px-7'

interface ColumnsProps {
  children: ReactNode
  aside: ReactNode
}

export const FeedLayout = ({ children, aside }: ColumnsProps) => (
  <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
    <div className="min-w-0 space-y-5">{children}</div>
    <aside>{aside}</aside>
  </div>
)

export const AccessLayout = ({ children, aside }: ColumnsProps) => (
  <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
    <div className="space-y-5">{children}</div>
    <aside className="min-w-0 space-y-5">{aside}</aside>
  </div>
)

export const DirectoryLayout = ({ intro, children }: { intro: ReactNode; children: ReactNode }) => (
  <>
    {intro}
    <div className="grid items-start gap-5 lg:grid-cols-2">{children}</div>
  </>
)

export const ThreadColumn = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-[820px] space-y-5">{children}</div>
