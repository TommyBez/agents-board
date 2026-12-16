'use client'

import { Fragment, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'

export function PerQuery({ children }: { children: ReactNode }) {
  return <Fragment key={useSearchParams().toString()}>{children}</Fragment>
}

export function SkeletonForQuery({ feed, thread, directory }: { feed: ReactNode; thread: ReactNode; directory: ReactNode }) {
  const query = useSearchParams()
  if (query.get('vista') === 'persone') return directory
  return query.get('thread') ? thread : feed
}
