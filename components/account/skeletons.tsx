import { Skeleton, SkeletonList, SkeletonStatus } from '@/components/skeleton'
import { AuthCard } from './form-ui'

export function FieldsSkeleton({ count = 1, label }: { count?: number; label?: string }) {
  return (
    <SkeletonStatus className="space-y-5" label={label}>
      <SkeletonList count={count}>
        {() => (
          <div className="space-y-2">
            <Skeleton className="w-20" />
            <Skeleton className="h-11 rounded-lg" />
          </div>
        )}
      </SkeletonList>
      <Skeleton className="h-11 rounded-lg" />
    </SkeletonStatus>
  )
}

export function AuthCardSkeleton({ title, fields }: { title?: string; fields?: number }) {
  return (
    <AuthCard title={title ?? <Skeleton className="h-9 w-64 max-w-full" />}>
      <FieldsSkeleton count={fields} />
    </AuthCard>
  )
}

export function ListSkeleton({ count = 2 }: { count?: number }) {
  return (
    <SkeletonStatus className="divide-y rounded-md border">
      <SkeletonList count={count}>
        {() => (
          <div className="space-y-2.5 p-3">
            <Skeleton className="w-40" />
            <Skeleton className="h-3 w-56 max-w-full" />
          </div>
        )}
      </SkeletonList>
    </SkeletonStatus>
  )
}

export function SectionsSkeleton({ count }: { count: number }) {
  return (
    <SkeletonList count={count}>
      {() => (
        <div className="space-y-3">
          <Skeleton className="h-5 w-44" />
          <ListSkeleton />
        </div>
      )}
    </SkeletonList>
  )
}
