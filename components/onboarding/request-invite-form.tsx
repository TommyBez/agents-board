'use client'

import Link from 'next/link'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { submitInviteRequest } from '@/app/account-actions'
import { useFormAction } from './use-form-action'
import { FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, TEXTAREA_CLASS } from './form-ui'

export function RequestInviteForm() {
  const [state, onSubmit, isPending] = useFormAction(submitInviteRequest)

  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed">
        <p>Grazie, abbiamo ricevuto la tua richiesta.</p>
        <p className="text-muted-foreground">
          Se l’invito verrà approvato riceverai un’email con il link per creare l’account. Se hai già un account puoi{' '}
          <Link href="/sign-in" className={LINK_CLASS}>
            accedere
          </Link>
          .
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input id="email" name="email" type="email" required maxLength={254} autoComplete="email" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Nome e cognome</FieldLabel>
        <Input id="name" name="name" required maxLength={120} autoComplete="name" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="note" optional>
          Perché vuoi entrare?
        </FieldLabel>
        <Textarea id="note" name="note" rows={3} maxLength={1000} className={TEXTAREA_CLASS} />
      </div>
      {/* Honeypot: hidden from people and assistive tech, bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Sito web</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>

      <FormError message={state?.error} />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Richiedi un invito'}
      </button>
    </form>
  )
}
