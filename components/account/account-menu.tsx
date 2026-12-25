import Link from 'next/link'
import { Suspense } from 'react'

import { getSessionMember } from '@/lib/session'
import { SPACES } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'

import { accountLinks } from './account-links'
import type { AccountPage } from './account-links'
import { SignOutButton } from './sign-out-button'

const ITEM = 'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export const AccountMenu = ({ isAdmin, current }: { isAdmin: boolean; current: AccountPage }) => (
  <nav aria-label="Account" className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
    <Link href="/" className={ITEM}>
      T-Board
    </Link>
    <Link href={SPACES} className={ITEM}>
      Spazi
    </Link>
    {accountLinks(isAdmin).map(({ key, href, label }) => (
      <Link
        key={key}
        href={href}
        aria-current={current === key ? 'page' : undefined}
        className={cn(ITEM, current === key && 'text-foreground font-medium')}
      >
        {label}
      </Link>
    ))}
    <SignOutButton className={cn(ITEM, 'disabled:opacity-50')} />
  </nav>
)

const LoadedMenu = async ({ current }: { current: AccountPage }) => {
  const me = await getSessionMember()
  return <AccountMenu isAdmin={me?.isAdmin === true} current={current} />
}

export const MemberMenu = ({ current }: { current: AccountPage }) => (
  <Suspense fallback={<AccountMenu isAdmin={false} current={current} />}>
    <LoadedMenu current={current} />
  </Suspense>
)
