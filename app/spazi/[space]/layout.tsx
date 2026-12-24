import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { Frame, FrameHeaderSkeleton } from '@/components/spaces/frame'
import { FrameHeader } from '@/components/spaces/header'
import { LiveUpdates } from '@/components/ui/live-updates'
import { getSessionMember } from '@/lib/session'
import { isOpen, isReachable } from '@/lib/spaces/access'
import { isShared } from '@/lib/spaces/identity'

import { spaceOf } from './space'

type Params = Promise<{ space: string }>

const SpaceHeader = async ({ params }: { params: Params }) => {
  const [{ space: path }, me] = await Promise.all([params, getSessionMember()])
  const space = me && (await spaceOf(me.userId, path))
  if (!space || !isReachable(space)) {
    return <FrameHeaderSkeleton tabs />
  }
  return <FrameHeader me={me} space={space} live={isOpen(space) && <LiveUpdates space={isShared(space) ? path : undefined} />} />
}

export default function SpaceLayout({ children, params }: { children: ReactNode; params: Params }) {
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
