'use client'

import { Fragment, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'

export function Fresh({ children }: { children: ReactNode }) {
  return <Fragment key={useRouter().bfcacheId}>{children}</Fragment>
}
