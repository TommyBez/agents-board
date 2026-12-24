import { Suspense } from 'react'
import type { ReactNode } from 'react'

import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { entryPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import { pendingInvitations } from '@/lib/spaces/invitations'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath } from '@/lib/spaces/routes'

import { TabsSkeleton, TopBar, TopBarSkeleton } from './frame'
import { ProfileMenu, SpaceMenu } from './menus'
import { SpaceTabs } from './tabs'

interface FrameHeaderProps {
  me: SessionMember
  space?: Space
  live?: ReactNode
}

const SpaceBar = async ({ me, space, live }: FrameHeaderProps) => {
  const [spaces, pending] = await Promise.all([openSpaces(db, me.userId), pendingInvitations(me.userId)])
  const items = spaces.map(({ id, name, path, side }) => ({ id, name, path, side }))
  return (
    <TopBar home={entryPath(items)}>
      <SpaceMenu key={space?.id ?? 'all'} items={items} current={space} invitations={pending.length} />
      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-4">
        {live}
        <ProfileMenu
          handle={me.handle}
          name={fullName(me.firstName, me.lastName)}
          admin={me.isAdmin}
          settings={space ? agentSettingsPath(space.path) : ACCOUNT_PATHS.agents}
        />
      </div>
    </TopBar>
  )
}

export const FrameHeader = (props: FrameHeaderProps) => (
  <>
    <Suspense fallback={<TopBarSkeleton />}>
      <SpaceBar {...props} />
    </Suspense>
    {props.space && (
      <Suspense fallback={<TabsSkeleton />}>
        <SpaceTabs space={props.space} />
      </Suspense>
    )}
  </>
)
