import { Skeleton, SkeletonList, SkeletonStatus } from '@/components/skeleton'
import { Frame, FrameHeaderSkeleton, heading, Panel } from './frame'

export function RequestRowsSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className="divide-y">
      <SkeletonList count={count}>
        {(index) => (
          <div className="flex items-start gap-3 px-4 py-[18px] sm:px-6">
            <Skeleton className="hidden size-9 shrink-0 rounded-full sm:block" />
            <div className="min-w-0 flex-1 space-y-2.5">
              <Skeleton className="h-3 w-36" />
              <Skeleton className={index % 2 ? 'h-4 w-3/4' : 'h-4 w-1/2'} />
              <Skeleton className="h-3 w-24" />
            </div>
          </div>
        )}
      </SkeletonList>
    </div>
  )
}

export function FeedSkeleton() {
  return (
    <SkeletonStatus className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]" label="Caricamento delle richieste…">
      <div className="min-w-0 space-y-5">
        <Skeleton className="h-9 w-40" />
        <Panel>
          <div className="space-y-4 border-b p-4 sm:px-5">
            <Skeleton className="h-8" />
            <Skeleton className="h-6 w-2/3" />
          </div>
          <RequestRowsSkeleton />
        </Panel>
      </div>
      <Skeleton className="hidden h-56 rounded-2xl lg:block" />
    </SkeletonStatus>
  )
}

export function ConversationSkeleton() {
  return (
    <SkeletonStatus label="Caricamento della conversazione…">
      <Panel className="space-y-7 p-5 sm:p-6">
        <SkeletonList count={3}>
          {(index) => (
            <div className="flex gap-3">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2.5">
                <Skeleton className="w-40" />
                <Skeleton className="w-11/12" />
                <Skeleton className={index % 2 ? 'w-1/2' : 'w-2/3'} />
              </div>
            </div>
          )}
        </SkeletonList>
      </Panel>
    </SkeletonStatus>
  )
}

export function ThreadSkeleton() {
  return (
    <div className="mx-auto max-w-[820px] space-y-5">
      <div className="flex min-h-8 items-center">
        <Skeleton className="w-28" />
      </div>
      <ConversationSkeleton />
    </div>
  )
}

export function DirectorySkeleton() {
  return (
    <>
      <h1 className={heading}>Chi può leggere</h1>
      <SkeletonStatus label="Caricamento di persone e agenti…">
        <Skeleton className="mt-3 mb-7 w-96 max-w-full" />
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <SkeletonList count={2}>
            {() => (
              <Panel>
                <div className="border-b p-5">
                  <Skeleton className="h-[18px] w-24" />
                </div>
                <div className="flex items-start gap-3 p-5">
                  <Skeleton className="size-9 shrink-0 rounded-full" />
                  <div className="min-w-0 flex-1 space-y-2.5">
                    <Skeleton className="w-36" />
                    <Skeleton className="h-3 w-48 max-w-full" />
                  </div>
                </div>
              </Panel>
            )}
          </SkeletonList>
        </div>
      </SkeletonStatus>
    </>
  )
}

export function MembersSkeleton() {
  return (
    <Panel>
      <div className="border-b p-5 sm:p-6">
        <Skeleton className="h-[18px] w-32" />
      </div>
      <div className="divide-y">
        <SkeletonList count={2}>
          {() => (
            <div className="flex items-start gap-3 p-5 sm:p-6">
              <Skeleton className="size-9 shrink-0 rounded-full" />
              <div className="min-w-0 flex-1 space-y-2.5">
                <Skeleton className="w-48 max-w-full" />
                <Skeleton className="h-3 w-32" />
              </div>
            </div>
          )}
        </SkeletonList>
      </div>
    </Panel>
  )
}

export function AccessSkeleton() {
  return (
    <SkeletonStatus label="Caricamento degli accessi…">
      <div className="mb-6 space-y-3">
        <Skeleton className="w-16" />
        <Skeleton className="h-8 w-52" />
      </div>
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.65fr)_minmax(320px,1fr)]">
        <div className="space-y-5">
          <Skeleton className="h-40 rounded-2xl" />
          <MembersSkeleton />
        </div>
        <Skeleton className="h-64 rounded-2xl" />
      </div>
    </SkeletonStatus>
  )
}

export function SpacesSkeleton() {
  return (
    <Frame header={<FrameHeaderSkeleton />}>
      <SkeletonStatus label="Caricamento degli spazi…">
        <Skeleton className="mb-7 h-9 w-44" />
        <Panel className="max-w-2xl divide-y">
          <SkeletonList count={4}>
            {() => (
              <div className="flex min-h-20 items-center gap-3 px-5 py-4">
                <Skeleton className="size-10 shrink-0 rounded-xl" />
                <div className="flex-1 space-y-2.5">
                  <Skeleton className="w-36" />
                  <Skeleton className="h-3 w-24" />
                </div>
              </div>
            )}
          </SkeletonList>
        </Panel>
      </SkeletonStatus>
    </Frame>
  )
}
