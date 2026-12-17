'use client'

import Link from 'next/link'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { ADMIN_ACCESS_TTL_MS, HONEYPOT, INVITE_REQUEST_LIMITS } from '@/lib/accounts/invite-limits'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import type { ActionResult } from '@/lib/action-result'
import { durationInItalian } from '@/lib/dates'
import { useFormAction } from '@/components/account/use-form-action'
import { FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, TEXTAREA_CLASS } from '@/components/account/form-ui'

type FormAction = (formData: FormData) => Promise<ActionResult>

function Honeypot() {
  return (
    <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
      <label htmlFor={HONEYPOT}>Sito web</label>
      <input id={HONEYPOT} name={HONEYPOT} type="text" tabIndex={-1} autoComplete="off" />
    </div>
  )
}

export function RequestInviteForm({ submit }: { submit: FormAction }) {
  const [state, onSubmit, isPending] = useFormAction(submit)

  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed">
        <p>Richiesta ricevuta.</p>
        <p className="text-muted-foreground">
          In caso di approvazione riceverai l’invito via email. <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>Accedi</Link>
        </p>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input id="email" name="email" type="email" required maxLength={EMAIL_MAX_LENGTH} autoComplete="email" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Nome e cognome</FieldLabel>
        <Input id="name" name="name" required maxLength={INVITE_REQUEST_LIMITS.name} autoComplete="name" className={FIELD_CLASS} />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="note" optional>
          Perché vuoi entrare?
        </FieldLabel>
        <Textarea id="note" name="note" rows={3} maxLength={INVITE_REQUEST_LIMITS.note} className={TEXTAREA_CLASS} />
      </div>
      <Honeypot />

      <FormError message={state?.error} />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Richiedi un invito'}
      </button>
    </form>
  )
}

export function AdminAccessRequestForm({ request }: { request: FormAction }) {
  const [state, onSubmit, isPending] = useFormAction(request)
  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <p>Richiesta ricevuta.</p>
        <p className="text-muted-foreground">
          Se manca l’account amministratore, il link per crearlo arriverà via email. Scade dopo {durationInItalian(ADMIN_ACCESS_TTL_MS)}.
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
