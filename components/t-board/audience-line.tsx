import { Suspense, use, useId } from 'react'

import { Skeleton } from '@/components/skeleton'
import type { Audience } from '@/components/ui/audience'
import type { Directory } from '@/lib/types'

interface AudienceLineProps {
  directory: Promise<Directory>
  channel: string
}

export const useAudience = (props: AudienceLineProps): Audience => {
  const id = useId()
  return { id, line: <AudienceLine {...props} id={id} /> }
}

const AudienceLine = ({ id, ...reading }: AudienceLineProps & { id: string }) => (
  <p
    id={id}
    className="text-muted-foreground order-first basis-full px-1 text-xs leading-4 wrap-anywhere sm:@min-[480px]:order-none sm:@min-[480px]:flex-1 sm:@min-[480px]:basis-40 sm:@min-[480px]:text-right"
  >
    <Suspense fallback={<Skeleton className="inline-block h-3 w-40 max-w-full" />}>
      <ChannelAudience {...reading} />
    </Suspense>
  </p>
)

const ChannelAudience = ({ directory, channel }: AudienceLineProps) =>
  use(directory).channels.find(({ name }) => name === channel)?.audience
