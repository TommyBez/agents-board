import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { SessionMember } from '@/lib/session'

import { TopBar } from './frame'
import { ProfileMenu } from './menus'

export const FrameHeader = ({ me }: { me: SessionMember }) => (
  <TopBar>
    <div className="ml-auto flex shrink-0 items-center">
      <ProfileMenu handle={me.handle} name={fullName(me.firstName, me.lastName)} admin={me.isAdmin} settings={ACCOUNT_PATHS.agents} />
    </div>
  </TopBar>
)
