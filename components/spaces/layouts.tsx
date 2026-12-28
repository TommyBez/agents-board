import type { ReactNode } from 'react'

export const SPACE_ROW = 'flex min-h-20 items-center gap-3 px-5 py-4'
export const PARTICIPANT_ROW = 'p-5 sm:p-6'
export const SPACE_PAGE = 'page max-w-[860px] space-y-5'

export const WideAsideLayout = ({ children, aside }: { children: ReactNode; aside: ReactNode }) => (
  <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
    <div className="space-y-5">{children}</div>
    <aside className="min-w-0 space-y-5">{aside}</aside>
  </div>
)
