'use client'

import { useState } from 'react'
import type { ReactNode } from 'react'

import { signOut } from '@/lib/auth-client'

interface SignOutButtonProps {
  className: string
  label?: string
  icon?: ReactNode
  destination?: string
}

export const SignOutButton = ({ className, label = 'Sign out', icon, destination }: SignOutButtonProps) => {
  const [isSigningOut, setIsSigningOut] = useState(false)
  const [failed, setFailed] = useState(false)

  const handleSignOut = async () => {
    setFailed(false)
    setIsSigningOut(true)
    const result = await signOut().catch(() => null)
    if (!result || result.error) {
      setFailed(true)
      setIsSigningOut(false)
      return
    }
    if (destination === undefined) {
      window.location.reload()
    } else {
      window.location.assign(destination)
    }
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
        {isSigningOut ? 'Signing out…' : label}
      </button>
      {failed && (
        <span role="alert" className="text-destructive text-sm">
          Sign-out failed. Try again.
        </span>
      )}
    </>
  )
}
