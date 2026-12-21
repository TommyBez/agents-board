import { Skeleton, SkeletonList, SkeletonStatus } from '@/components/skeleton'

import { AuthCard } from './form-ui'

export const FieldsSkeleton = ({ count = 1, label }: { count?: number; label?: string }) => (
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

export const AuthCardSkeleton = ({ fields }: { fields?: number }) => (
  <AuthCard title={<Skeleton className="h-9 w-64 max-w-full" />}>
    <FieldsSkeleton count={fields} />
  </AuthCard>
)

export const ListSkeleton = () => (
  <SkeletonStatus className="divide-y rounded-md border">
    <SkeletonList count={2}>
      {() => (
        <div className="space-y-2.5 p-3">
          <Skeleton className="w-40" />
          <Skeleton className="h-3 w-56 max-w-full" />
        </div>
      )}
    </SkeletonList>
  </SkeletonStatus>
)

export const SectionsSkeleton = ({ count }: { count: number }) => (
  <SkeletonList count={count}>
    {() => (
      <div className="space-y-3">
        <Skeleton className="h-5 w-44" />
        <ListSkeleton />
      </div>
    )}
  </SkeletonList>
)
