'use client'

import Link from 'next/link'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { requestAdminAccessAction, submitInviteRequest } from '@/app/request-invite/actions'
import { HONEYPOT, INVITE_LIMITS } from '@/lib/accounts/forms'
import { useFormAction } from './use-form-action'
import { FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, TEXTAREA_CLASS } from './form-ui'

function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label htmlFor={HONEYPOT}>Sito web</label>
      <input id={HONEYPOT} name={HONEYPOT} type="text" tabIndex={-1} autoComplete="off" />
    </div>
  )
}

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
        <Input id="email" name="email" type="email" required maxLength={INVITE_LIMITS.email} autoComplete="email" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Nome e cognome</FieldLabel>
        <Input id="name" name="name" required maxLength={INVITE_LIMITS.name} autoComplete="name" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="note" optional>
          Perché vuoi entrare?
        </FieldLabel>
        <Textarea id="note" name="note" rows={3} maxLength={INVITE_LIMITS.note} className={TEXTAREA_CLASS} />
      </div>
      <Honeypot />

      <FormError message={state?.error} />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Richiedi un invito'}
      </button>
    </form>
  )
}

export function AdminAccessRequestForm() {
  const [state, onSubmit, isPending] = useFormAction(requestAdminAccessAction)
  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <p>Richiesta ricevuta.</p>
        <p className="text-muted-foreground">
          Se l’account amministratore non esiste ancora, all’indirizzo email dell’amministratore arriva un link per crearlo. Il link
          vale un’ora; se non lo trovi, controlla lo spam o riprova tra qualche minuto.
        </p>
      </div>
    )
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <Honeypot />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Sono l’amministratore'}
      </button>
    </form>
  )
}
