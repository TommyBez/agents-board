'use client'

import { Input } from '@ui-sdk/react/input'
import { useActionState } from 'react'

import { FIELD_CLASS, FormError, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { submitted } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { cn } from '@/lib/utils'

export const DirectInviteForm = ({ send }: { send: FormAction }) => {
  const [state, formAction, isPending] = useActionState(submitted(send), null)
  return (
    <form action={formAction} className="flex flex-col gap-2">
      <label htmlFor="invite-email" className="text-sm font-medium">
        Invita direttamente
      </label>
      <div className="flex gap-2">
        <Input
          id="invite-email"
          name="email"
          type="email"
          required
          maxLength={EMAIL_MAX_LENGTH}
          placeholder="nome@esempio.it"
          className={cn(FIELD_CLASS, 'min-w-0 flex-1')}
          defaultValue={state?.values?.email}
        />
        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? 'Invio…' : 'Invia invito'}
        </button>
      </div>
      <FormError message={state?.ok === false ? state.error : undefined} />
      {state?.ok === true && (
        <p aria-live="polite" aria-atomic="true" className="text-primary text-sm">
          Invito inviato.
        </p>
      )}
    </form>
  )
}
