import { Suspense } from 'react'

import { FeedStream } from '@/components/t-board/routes/stream-section'
import { hasSchedulesNotice, parsePages } from '@/lib/spaces/routes'

type Query = Record<string, string | string[] | undefined>

interface FeedPageProps {
  params: Promise<{ space: string; channel: string }>
  searchParams: Promise<Query>
}

export default function FeedPage({ params, searchParams }: FeedPageProps) {
  return (
    <>
      <Suspense fallback={null}>{searchParams.then((query) => hasSchedulesNotice(query) && <SchedulesNotice />)}</Suspense>
      <FeedStream feed={Promise.all([params, searchParams]).then(([place, query]) => ({ ...place, pages: parsePages(query) }))} />
    </>
  )
}

const SchedulesNotice = () => (
  <output className="mx-4 mt-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 sm:mx-6">
    Alcuni messaggi programmati potrebbero ancora partire.
  </output>
)
