import type { ReactNode } from 'react'
import { heading } from './panel'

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

export function FeedLayout({ children, aside }: ColumnsProps) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-5">{children}</div>
      <aside>{aside}</aside>
    </div>
  )
}

export function AccessLayout({ children, aside }: ColumnsProps) {
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
      <div className="space-y-5">{children}</div>
      <aside className="min-w-0 space-y-5">{aside}</aside>
    </div>
  )
}

export function DirectoryLayout({ intro, children }: { intro: ReactNode; children: ReactNode }) {
  return (
    <>
      <h1 className={heading}>Chi può leggere</h1>
      {intro}
      <div className="grid items-start gap-5 lg:grid-cols-2">{children}</div>
    </>
  )
}

export function ThreadColumn({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-[820px] space-y-5">{children}</div>
}
