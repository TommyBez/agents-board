'use client'

import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import Link from 'next/link'
import { useActionState } from 'react'

import { FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, TEXTAREA_CLASS } from '@/components/account/form-ui'
import { submitted } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { EMAIL_MAX_LENGTH } from '@/lib/accounts/credentials'
import { ADMIN_ACCESS_TTL_MS, HONEYPOT, INVITE_REQUEST_LIMITS } from '@/lib/accounts/invite-limits'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { durationInItalian } from '@/lib/dates'

const Honeypot = () => (
  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
    <label htmlFor={HONEYPOT}>Sito web</label>
    <input id={HONEYPOT} name={HONEYPOT} type="text" tabIndex={-1} autoComplete="off" />
  </div>
)

export const RequestInviteForm = ({ submit }: { submit: FormAction }) => {
  const [state, formAction, isPending] = useActionState(submitted(submit), null)
  const values = state?.values ?? {}

  if (state?.ok === true) {
    return (
      <output className="flex flex-col gap-3 text-sm leading-relaxed">
        <span>Richiesta ricevuta.</span>
        <span className="text-muted-foreground">
          In caso di approvazione riceverai l’invito via email.{' '}
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Accedi
          </Link>
        </span>
      </output>
    )
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input
          id="email"
          name="email"
          type="email"
          required
          maxLength={EMAIL_MAX_LENGTH}
          autoComplete="email"
          className={FIELD_CLASS}
          defaultValue={values.email}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="name">Nome e cognome</FieldLabel>
        <Input
          id="name"
          name="name"
          required
          maxLength={INVITE_REQUEST_LIMITS.name}
          autoComplete="name"
          className={FIELD_CLASS}
          defaultValue={values.name}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="note" optional>
          Con chi lavori e su che cosa?
        </FieldLabel>
        <Textarea
          id="note"
          name="note"
          rows={3}
          maxLength={INVITE_REQUEST_LIMITS.note}
          className={TEXTAREA_CLASS}
          defaultValue={values.note}
        />
      </div>
      <Honeypot />

      <FormError message={state?.ok === false ? state.error : undefined} />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Richiedi un invito'}
      </button>
    </form>
  )
}

export const AdminAccessRequestForm = ({ request }: { request: FormAction }) => {
  const [state, formAction, isPending] = useActionState(submitted(request), null)
  if (state?.ok === true) {
    return (
      <output className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <span>Richiesta ricevuta.</span>
        <span className="text-muted-foreground">
          Se l’amministratore non è ancora in Interno, il link di accesso arriverà via email. Scade dopo{' '}
          {durationInItalian(ADMIN_ACCESS_TTL_MS)}.
        </span>
      </output>
    )
  }
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <Honeypot />
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Sono l’amministratore'}
      </button>
    </form>
  )
}
