import { Suspense } from 'react'
import type { ReactNode } from 'react'

export const ViewGrid = ({ header, children }: { header: ReactNode; children: ReactNode }) => (
  <div className="grid h-dvh min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_auto]">
    <div className="col-start-1 row-start-1 min-w-0">{header}</div>
    {children}
  </div>
)

export const ViewMain = ({ fallback, children }: { fallback?: ReactNode; children: ReactNode }) => (
  <main className="col-start-1 row-start-2 flex min-h-0 min-w-0 flex-col">
    {fallback === undefined ? children : <Suspense fallback={fallback}>{children}</Suspense>}
  </main>
)
