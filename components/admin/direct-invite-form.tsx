'use client'

import { Input } from '@ui-sdk/react/input'

import { sendDirectInvite } from '@/app/admin/actions'
import { EMAIL_INPUT, FIELD_CLASS, FormError, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { useSubmission } from '@/components/ui/action-form'
import { cn } from '@/lib/utils'

export const DirectInviteForm = () => {
  const { form, pending, done, error } = useSubmission(sendDirectInvite)
  return (
    <form {...form} className="flex flex-col gap-2">
      <label htmlFor="invite-email" className="text-sm font-medium">
        Invita direttamente
      </label>
      <div className="flex gap-2">
        <Input id="invite-email" placeholder="nome@esempio.it" className={cn(FIELD_CLASS, 'min-w-0 flex-1')} {...EMAIL_INPUT} />
        <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
          {pending ? 'Invio…' : 'Invia invito'}
        </button>
      </div>
      <FormError message={error} />
      {done && (
        <p aria-live="polite" aria-atomic="true" className="text-primary text-sm">
          Invito inviato.
        </p>
      )}
    </form>
  )
}
