'use client'

import { Input } from '@ui-sdk/react/input'

import { sendDirectInvite } from '@/app/admin/actions'
import { EMAIL_INPUT, FIELD_CLASS, FieldLabel, FormError, SubmitButton } from '@/components/account/form-ui'
import { useSubmission } from '@/components/ui/action-form'
import { cn } from '@/lib/utils'

export const DirectInviteForm = () => {
  const { form, pending, saved, error } = useSubmission(sendDirectInvite)
  return (
    <form {...form} className="flex flex-col gap-2">
      <FieldLabel htmlFor="invite-email">Invita direttamente</FieldLabel>
      <div className="flex gap-2">
        <Input id="invite-email" placeholder="nome@esempio.it" className={cn(FIELD_CLASS, 'min-w-0 flex-1')} {...EMAIL_INPUT} />
        <SubmitButton pending={pending} label="Invia invito" />
      </div>
      <FormError message={error} />
      {saved && (
        <p aria-live="polite" aria-atomic="true" className="text-primary text-sm">
          Invito inviato.
        </p>
      )}
    </form>
  )
}
