import type { ReactNode } from 'react'

export const Empty = ({ children }: { children: ReactNode }) => (
  <p className="border-border text-muted-foreground rounded-md border border-dashed px-4 py-6 text-center text-sm">{children}</p>
)
