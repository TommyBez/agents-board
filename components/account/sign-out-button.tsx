'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'

import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { authClient } from '@/lib/auth-client'

interface SignOutButtonProps {
  className: string
  label?: string
  icon?: ReactNode
  destination?: string
}

export const SignOutButton = ({ className, label = 'Esci', icon, destination = ACCOUNT_PATHS.signIn }: SignOutButtonProps) => {
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [failed, setFailed] = useState(false)

  const handleSignOut = async () => {
    setFailed(false)
    setIsSigningOut(true)
    const result = await authClient.signOut().catch(() => null)
    if (!result || result.error) {
      setFailed(true)
      setIsSigningOut(false)
      return
    }
    window.location.assign(destination)
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void handleSignOut()
        }}
        disabled={isSigningOut}
        className={className}
      >
        {icon}
        {isSigningOut ? 'Uscita…' : label}
      </button>
      {failed && (
        <span role="alert" className="text-destructive text-sm">
          Uscita non riuscita. Riprova.
        </span>
      )}
    </>
  )
}
