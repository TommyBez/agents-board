import { PopoverTrigger } from '@ui-sdk/react/popover'
import { ChevronDown } from 'lucide-react'
import { Suspense } from 'react'

import { AccountPopover } from '@/components/account/account-popover'
import { Avatar } from '@/components/ui/avatar'
import { LiveUpdates } from '@/components/ui/live-updates'
import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { entryPath } from '@/lib/channels/routes'
import { db } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { isOpen, openSpaces } from '@/lib/spaces/access'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath } from '@/lib/spaces/routes'

import { TabsSkeleton, TopBar, TopBarSkeleton } from './frame'
import { SpaceMenu } from './menus'
import { SpaceTabs } from './tabs'

interface FrameHeaderProps {
  me: SessionMember
  space?: Space
}

const SpaceBar = async ({ me, space }: FrameHeaderProps) => {
  const spaces = await openSpaces(db, me.userId)
  const items = spaces.map(({ id, name, path, side }) => ({ id, name, path, side }))
  return (
    <TopBar home={entryPath(items)}>
      <SpaceMenu key={space?.id ?? 'all'} items={items} current={space} />
      <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-4">
        {space && isOpen(space) && <LiveUpdates space={space.path} />}
        <AccountPopover
          handle={me.handle}
          isAdmin={me.isAdmin}
          agentsHref={space ? agentSettingsPath(space.path) : ACCOUNT_PATHS.agents}
          side="bottom"
          align="end"
          trigger={
            <PopoverTrigger
              className="hover:bg-muted flex min-h-10 shrink-0 items-center gap-1.5 rounded-xl pr-1 pl-1.5"
              aria-label="Menu account"
            >
              <Avatar name={fullName(me.firstName, me.lastName)} kind="human" handle={me.handle} size="sm" />
              <ChevronDown size={14} className="hidden sm:block" aria-hidden />
            </PopoverTrigger>
          }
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
