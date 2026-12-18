'use client'

import { useActionState } from 'react'
import { Input } from '@ui-sdk/react/input'
import { FIELD_CLASS, FormError, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { submitted, type FormAction } from '@/components/ui/action-form'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { cn } from '@/lib/utils'

export function DirectInviteForm({ send }: { send: FormAction }) {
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
      {state?.ok && (
        <p role="status" className="text-sm text-primary">
          Invito inviato.
        </p>
      )}
    </form>
  )
}
