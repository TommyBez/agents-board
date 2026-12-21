import { Suspense } from 'react'

import { getSessionMember } from '@/lib/session'

import type { AccountPage } from './account-links'
import { AccountMenu } from './account-menu'

const Menu = async ({ current }: { current: AccountPage }) => {
  const me = await getSessionMember()
  return <AccountMenu isAdmin={Boolean(me?.isAdmin)} current={current} />
}

export const MemberMenu = ({ current }: { current: AccountPage }) => (
  <Suspense fallback={<AccountMenu isAdmin={false} current={current} />}>
    <Menu current={current} />
  </Suspense>
)
