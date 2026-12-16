import { Suspense, type ReactNode } from 'react'
import { Frame, FrameHeader, FrameHeaderSkeleton } from '@/components/spaces/frame'
import { pool } from '@/lib/db'
import { getSessionMember } from '@/lib/session'
import { spaceFor } from '@/lib/spaces/access'

type Params = Promise<{ space: string }>

async function SpaceHeader({ params }: { params: Params }) {
  const [{ space: path }, me] = await Promise.all([params, getSessionMember()])
  const space = me && ((await spaceFor(pool, me.userId, path)) ?? (await spaceFor(pool, me.userId, path, true)))
  if (!me || !space) return <FrameHeaderSkeleton tabs />
  return <FrameHeader me={me} space={space} />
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
