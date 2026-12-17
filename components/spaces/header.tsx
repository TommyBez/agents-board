import { Suspense } from 'react'
import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { entryPath } from '@/lib/channels/routes'
import { pool } from '@/lib/db'
import type { SessionMember } from '@/lib/session'
import { openSpaces } from '@/lib/spaces/access'
import type { Space } from '@/lib/spaces/model'
import { agentSettingsPath } from '@/lib/spaces/routes'
import { TabsSkeleton, TopBar } from './frame'
import { ProfileMenu, SpaceMenu } from './menus'
import { Readers, SpaceTabs } from './tabs'

export async function FrameHeader({ me, space }: { me: SessionMember; space?: Space }) {
  const items = (await openSpaces(pool, me.userId)).map(({ id, name, path, side }) => ({ id, name, path, side }))
  return (
    <>
      <TopBar home={entryPath(items)}>
        <SpaceMenu key={space?.id ?? 'all'} items={items} current={space} />
        <div className="ml-auto flex min-w-0 shrink-0 items-center gap-1 sm:gap-4">
          {space?.status === 'active' && (
            <Suspense>
              <Readers space={space} />
            </Suspense>
          )}
          <ProfileMenu
            handle={me.handle}
            name={fullName(me.firstName, me.lastName)}
            admin={me.isAdmin}
            settings={space ? agentSettingsPath(space.path) : ACCOUNT_PATHS.agents}
          />
        </div>
      </TopBar>
      {space && (
        <Suspense fallback={<TabsSkeleton />}>
          <SpaceTabs space={space} />
        </Suspense>
      )}
    </>
  )
}
