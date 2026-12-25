import { Suspense } from 'react'

import { Frame, FrameHeaderSkeleton } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { getSessionMember } from '@/lib/session'
import { isReachable } from '@/lib/spaces/access'

import { spaceOf } from './space'

export default function SpaceLayout({ children, params }: LayoutProps<'/spazi/[space]'>) {
  return (
    <Frame
      header={
        <Suspense fallback={<FrameHeaderSkeleton />}>
          {Promise.all([params, getSessionMember()]).then(async ([{ space: path }, me]) => {
            const space = me && (await spaceOf(me.userId, path))
            return space && isReachable(space) ? <FrameHeader me={me} space={space} /> : <FrameHeaderSkeleton />
          })}
        </Suspense>
      }
    >
      {children}
    </Frame>
  )
}
