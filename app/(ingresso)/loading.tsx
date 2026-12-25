import { Brand } from '@/components/brand'
import { SkeletonStatus } from '@/components/skeleton'

export default function HomeLoading() {
  return (
    <main className="bg-sidebar grid min-h-dvh place-items-center">
      <SkeletonStatus className="animate-pulse">
        <Brand />
      </SkeletonStatus>
    </main>
  )
}
