'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { clearDrafts } from '@/components/t-board/drafts'
import { signOut } from '@/lib/auth-client'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { cn } from '@/lib/utils'

interface AccountMenuProps {
  isAdmin: boolean
  current: 'profile' | 'agents' | 'admin'
}

const ITEM = 'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring'

export function SignOutButton({ className, icon, changeAccount }: { className: string; icon?: ReactNode; changeAccount?: boolean }) {
  const router = useRouter()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [failed, setFailed] = useState(false)

  async function handleSignOut() {
    setFailed(false)
    setIsSigningOut(true)
    const result = await signOut().catch(() => null)
    if (!result || result.error) {
      setFailed(true)
      setIsSigningOut(false)
      return
    }
    clearDrafts()
    if (!changeAccount) router.replace(ACCOUNT_PATHS.signIn)
    router.refresh()
  }

  return (
    <>
      <button type="button" onClick={handleSignOut} disabled={isSigningOut} className={className}>
        {icon}
        {isSigningOut ? 'Uscita…' : changeAccount ? 'Cambia account' : 'Esci'}
      </button>
      {failed && (
        <span role="alert" className="text-sm text-destructive">
          Uscita non riuscita. Riprova.
        </span>
      )}
    </>
  )
}

export function AccountMenu({ isAdmin, current }: AccountMenuProps) {
  const items = [
    { key: 'board', href: '/', label: 'T-Board' },
    { key: 'spaces', href: '/spazi', label: 'Spazi' },
    { key: 'profile', href: ACCOUNT_PATHS.profile, label: 'Profilo' },
    { key: 'agents', href: ACCOUNT_PATHS.agents, label: 'Agenti' },
    ...(isAdmin ? [{ key: 'admin', href: ACCOUNT_PATHS.admin, label: 'Amministrazione' }] : []),
  ]

  return (
    <nav aria-label="Account" className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
      {items.map((item) => (
        <Link key={item.key} href={item.href} aria-current={current === item.key ? 'page' : undefined} className={cn(ITEM, current === item.key && 'font-medium text-foreground')}>
          {item.label}
        </Link>
      ))}
      <SignOutButton className={cn(ITEM, 'disabled:opacity-50')} />
    </nav>
  )
}
