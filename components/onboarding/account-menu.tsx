'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { signOut } from '@/lib/auth-client'
import { cn } from '@/lib/utils'

interface AccountMenuProps {
  isAdmin: boolean
  /** The page being shown, so its own link is marked current. */
  current?: 'board' | 'profile' | 'agents' | 'admin'
  className?: string
}

const ITEM = 'rounded-sm underline-offset-4 hover:text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring'

/** Account entry points: board, profile, connected agents, admin area (admins only), sign out. */
export function AccountMenu({ isAdmin, current, className }: AccountMenuProps) {
  const router = useRouter()
  const [isSigningOut, setIsSigningOut] = useState(false)
  const items = [
    { key: 'board', href: '/c/generale', label: 'Canali' },
    { key: 'profile', href: '/profile', label: 'Profilo' },
    { key: 'agents', href: '/settings/agents', label: 'Agenti' },
    ...(isAdmin ? [{ key: 'admin', href: '/admin', label: 'Amministrazione' }] : []),
  ]

  async function handleSignOut() {
    setIsSigningOut(true)
    await signOut()
    router.push('/sign-in')
    router.refresh()
  }

  return (
    <nav aria-label="Account" className={cn('flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground', className)}>
      {items.map((item) => (
        <Link key={item.key} href={item.href} aria-current={current === item.key ? 'page' : undefined} className={cn(ITEM, current === item.key && 'font-medium text-foreground')}>
          {item.label}
        </Link>
      ))}
      <button type="button" onClick={handleSignOut} disabled={isSigningOut} className={cn(ITEM, 'disabled:opacity-50')}>
        {isSigningOut ? 'Uscita…' : 'Esci'}
      </button>
    </nav>
  )
}
