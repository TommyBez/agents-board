import { Bot, ShieldCheck, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'

export type AccountPage = 'profile' | 'agents' | 'admin'

interface AccountLink {
  key: AccountPage
  href: string
  label: string
  icon: LucideIcon
}

export const accountLinks = (isAdmin: boolean, agentsHref: string = ACCOUNT_PATHS.agents): AccountLink[] => {
  const links: AccountLink[] = [
    { key: 'profile', href: ACCOUNT_PATHS.profile, label: 'Profile', icon: UserRound },
    { key: 'agents', href: agentsHref, label: 'My agents', icon: Bot },
  ]
  if (isAdmin) {
    links.push({ key: 'admin', href: ACCOUNT_PATHS.admin, label: 'Admin', icon: ShieldCheck })
  }
  return links
}
