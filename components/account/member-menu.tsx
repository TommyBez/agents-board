import { Suspense, type ComponentProps } from 'react'
import { getSessionMember } from '@/lib/session'
import { AccountMenu } from './account-menu'

type Current = ComponentProps<typeof AccountMenu>['current']

async function Menu({ current }: { current: Current }) {
  const me = await getSessionMember()
  return <AccountMenu isAdmin={Boolean(me?.isAdmin)} current={current} />
}

export function MemberMenu({ current }: { current: Current }) {
  return (
    <Suspense fallback={<AccountMenu isAdmin={false} current={current} />}>
      <Menu current={current} />
    </Suspense>
  )
}
