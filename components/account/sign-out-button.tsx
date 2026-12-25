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
  const [state, setState] = useState<'ready' | 'pending' | 'failed'>('ready')

  const signOut = async () => {
    setState('pending')
    const result = await authClient.signOut().catch(() => null)
    if (!result || result.error) {
      setState('failed')
    } else {
      window.location.assign(destination)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void signOut()
        }}
        disabled={state === 'pending'}
        className={className}
      >
        {icon}
        {state === 'pending' ? 'Uscita…' : label}
      </button>
      {state === 'failed' && (
        <span role="alert" className="text-destructive text-sm">
          Uscita non riuscita. Riprova.
        </span>
      )}
    </>
  )
}
