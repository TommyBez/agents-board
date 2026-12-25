import { Bot, ShieldCheck, UserRound } from 'lucide-react'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'

export type AccountPage = 'profile' | 'agents' | 'admin'

export const accountLinks = (isAdmin: boolean, agentsHref: string = ACCOUNT_PATHS.agents) => [
  { key: 'profile', href: ACCOUNT_PATHS.profile, label: 'Profilo', icon: UserRound },
  { key: 'agents', href: agentsHref, label: 'I miei agenti', icon: Bot },
  ...(isAdmin ? [{ key: 'admin', href: ACCOUNT_PATHS.admin, label: 'Amministrazione', icon: ShieldCheck }] : []),
]
