import { Suspense } from 'react'

import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import { entryPath } from '@/lib/spaces/routes'

import { TopBar, TopBarSkeleton } from './frame'
import { ProfileMenu } from './menus'
import { SpaceSwitch } from './space-switch'

const SpacesBar = async ({ me }: { me: SessionMember }) => {
  const spaces = await openSpaces(db, me.userId)
  return (
    <TopBar home={entryPath(spaces)}>
      <SpaceSwitch me={me} className="hover:bg-muted" />
      <div className="ml-auto flex shrink-0 items-center">
        <ProfileMenu handle={me.handle} name={fullName(me.firstName, me.lastName)} admin={me.isAdmin} settings={ACCOUNT_PATHS.agents} />
      </div>
    </TopBar>
  )
}

export const FrameHeader = ({ me }: { me: SessionMember }) => (
  <Suspense fallback={<TopBarSkeleton />}>
    <SpacesBar me={me} />
  </Suspense>
)
