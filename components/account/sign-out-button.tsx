'use client'

import { useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { clearDrafts } from '@/components/ui/draft-store'
import { signOut } from '@/lib/auth-client'

interface SignOutButtonProps {
  className: string
  label?: string
  icon?: ReactNode
  destination?: string
}

export function SignOutButton({ className, label = 'Esci', icon, destination }: SignOutButtonProps) {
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
    if (destination) router.replace(destination)
    router.refresh()
  }

  return (
    <>
      <button type="button" onClick={handleSignOut} disabled={isSigningOut} className={className}>
        {icon}
        {isSigningOut ? 'Uscita…' : label}
      </button>
      {failed && (
        <span role="alert" className="text-sm text-destructive">
          Uscita non riuscita. Riprova.
        </span>
      )}
    </>
  )
}
