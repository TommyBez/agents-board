import { Skeleton, SkeletonLines, SkeletonList, SkeletonStatus } from '@/components/skeleton'

import { AuthCard } from './form-ui'

export const FieldsSkeleton = ({ count = 1, label }: { count?: number; label?: string }) => (
  <SkeletonStatus className="space-y-5" label={label} lines={['h-11 rounded-lg']}>
    <SkeletonList count={count}>{() => <SkeletonLines className="space-y-2" lines={['w-20', 'h-11 rounded-lg']} />}</SkeletonList>
  </SkeletonStatus>
)

export const AuthCardSkeleton = ({ fields }: { fields?: number }) => (
  <AuthCard title={<Skeleton className="h-9 w-64 max-w-full" />}>
    <FieldsSkeleton count={fields} />
  </AuthCard>
)

export const ListSkeleton = () => (
  <SkeletonStatus className="divide-y rounded-md border">
    <SkeletonList count={2}>{() => <SkeletonLines className="space-y-2.5 p-3" lines={['w-40', 'h-3 w-56 max-w-full']} />}</SkeletonList>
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
