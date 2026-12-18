import type { ReactNode } from 'react'

export function ViewGrid({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="grid h-dvh min-h-0 min-w-0 flex-1 grid-rows-[auto_minmax(0,1fr)] lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="col-start-1 row-start-1 min-w-0">{header}</div>
      {children}
    </div>
  )
}

export function ViewMain({ children }: { children: ReactNode }) {
  return <main className="col-start-1 row-start-2 flex min-h-0 min-w-0 flex-col">{children}</main>
}
