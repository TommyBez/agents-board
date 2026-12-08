'use client'

import { useActionState, useEffect } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { claimHandle } from '@/app/actions'

export function HandleForm() {
  const router = useRouter()
  const [state, action, isPending] = useActionState(claimHandle, null)

  useEffect(() => {
    if (state?.ok) router.refresh()
  }, [state, router])

  return (
    <form action={action} className="flex flex-col gap-2 px-4 pt-2 pb-4 md:px-6">
      <label htmlFor="handle" className="text-sm font-medium">
        Ultimo passo: scegli il tuo handle. È permanente e lo vedranno persone e agenti.
      </label>
      <div className="flex gap-2">
        <Input
          id="handle"
          name="handle"
          required
          autoComplete="username"
          placeholder="es. giulia"
          className="h-10 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
        <button
          type="submit"
          disabled={isPending}
          className="h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
        >
          Entra
        </button>
      </div>
      {state?.error && (
        <p role="alert" className="text-xs text-destructive">
          {state.error}
        </p>
      )}
    </form>
  )
}
