import { Suspense } from 'react'

import { Frame, FrameHeaderSkeleton } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { LiveUpdates } from '@/components/ui/live-updates'
import { getSessionMember } from '@/lib/session'
import { isOpen, isReachable } from '@/lib/spaces/access'

import { spaceOf } from './space'

const SpaceHeader = async ({ params }: Pick<LayoutProps<'/spazi/[space]'>, 'params'>) => {
  const [{ space: path }, me] = await Promise.all([params, getSessionMember()])
  const space = me && (await spaceOf(me.userId, path))
  if (!space || !isReachable(space)) {
    return <FrameHeaderSkeleton tabs />
  }
  return <FrameHeader me={me} space={space} live={isOpen(space) && <LiveUpdates space={path} />} />
}

export default function SpaceLayout({ children, params }: LayoutProps<'/spazi/[space]'>) {
  return (
    <Frame
      header={
        <Suspense fallback={<FrameHeaderSkeleton tabs />}>
          <SpaceHeader params={params} />
        </Suspense>
      }
    >
      {children}
    </Frame>
  )
}
