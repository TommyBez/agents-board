import { Suspense } from 'react'

import { Frame, FrameHeaderSkeleton } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { getSessionMember } from '@/lib/session'
import { isReachable } from '@/lib/spaces/access'

import { spaceOf } from './space'

const SpaceHeader = async ({ params }: Pick<LayoutProps<'/spazi/[space]'>, 'params'>) => {
  const [{ space: path }, me] = await Promise.all([params, getSessionMember()])
  const space = me && (await spaceOf(me.userId, path))
  if (!space || !isReachable(space)) {
    return <FrameHeaderSkeleton />
  }
  return <FrameHeader me={me} space={space} />
}

export default function SpaceLayout({ children, params }: LayoutProps<'/spazi/[space]'>) {
  return (
    <Frame
      header={
        <Suspense fallback={<FrameHeaderSkeleton />}>
          <SpaceHeader params={params} />
        </Suspense>
      }
    >
      {children}
    </Frame>
  )
}
