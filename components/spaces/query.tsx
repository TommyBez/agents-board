'use client'

import { Fragment, type ReactNode } from 'react'
import { useSearchParams } from 'next/navigation'
import { parseSpaceView } from '@/lib/spaces/routes'

export function PerQuery({ children }: { children: ReactNode }) {
  return <Fragment key={useSearchParams().toString()}>{children}</Fragment>
}

export function SkeletonForQuery({ feed, thread, directory }: { feed: ReactNode; thread: ReactNode; directory: ReactNode }) {
  const query = useSearchParams()
  return { people: directory, thread, requests: feed }[parseSpaceView(Object.fromEntries(query)).kind]
}
