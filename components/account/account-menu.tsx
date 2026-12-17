import Link from 'next/link'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { SPACES } from '@/lib/spaces/routes'
import { cn } from '@/lib/utils'
import { accountLinks, type AccountPage } from './account-links'
import { SignOutButton } from './sign-out-button'

const ITEM = 'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export function AccountMenu({ isAdmin, current }: { isAdmin: boolean; current: AccountPage }) {
  return (
    <nav aria-label="Account" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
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
          className={cn(ITEM, current === key && 'font-medium text-foreground')}
        >
          {label}
        </Link>
      ))}
      <SignOutButton className={cn(ITEM, 'disabled:opacity-50')} destination={ACCOUNT_PATHS.signIn} />
    </nav>
  )
}
