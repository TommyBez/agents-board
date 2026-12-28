import Link from 'next/link'
import { Suspense } from 'react'

import { FeedStream } from '@/components/t-board/routes/stream-section'
import { hasSchedulesNotice, parsePages, scheduledPath } from '@/lib/spaces/routes'

type Query = Record<string, string | string[] | undefined>

interface FeedPageProps {
  params: Promise<{ space: string; channel: string }>
  searchParams: Promise<Query>
}

export default function FeedPage({ params, searchParams }: FeedPageProps) {
  return (
    <>
      <Suspense fallback={null}>
        {Promise.all([params, searchParams]).then(([{ space }, query]) => hasSchedulesNotice(query) && <SchedulesNotice space={space} />)}
      </Suspense>
      <FeedStream feed={Promise.all([params, searchParams]).then(([place, query]) => ({ ...place, pages: parsePages(query) }))} />
    </>
  )
}

const SchedulesNotice = ({ space }: { space: string }) => (
  <output className="mx-4 mt-3 block rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-950 sm:mx-6">
    Alcuni messaggi programmati potrebbero ancora partire.{' '}
    <Link className="font-medium underline" href={scheduledPath(space)}>
      Controlla gli invii
    </Link>
  </output>
)
