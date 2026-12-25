'use client'

import Link from 'next/link'

import { requestAdminAccessAction, submitInviteRequest } from '@/app/request-invite/actions'
import { EMAIL_INPUT, FormError, LINK_CLASS, OptionalTextArea, PRIMARY_BUTTON, TextField } from '@/components/account/form-ui'
import { useSubmission } from '@/components/ui/action-form'
import { ADMIN_ACCESS_TTL_MS, HONEYPOT, INVITE_REQUEST_LIMITS } from '@/lib/accounts/invite-limits'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { durationInItalian } from '@/lib/dates'

const Honeypot = () => (
  <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
    <label htmlFor={HONEYPOT}>Sito web</label>
    <input id={HONEYPOT} name={HONEYPOT} type="text" tabIndex={-1} autoComplete="off" />
  </div>
)

export const RequestInviteForm = () => {
  const { form, pending, done, error } = useSubmission(submitInviteRequest)

  if (done) {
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
    <form {...form} className="flex flex-col gap-4">
      <TextField label="Email" autoComplete="email" {...EMAIL_INPUT} />
      <TextField label="Nome e cognome" name="name" required maxLength={INVITE_REQUEST_LIMITS.name} autoComplete="name" />
      <OptionalTextArea label="Perché vuoi entrare?" name="note" maxLength={INVITE_REQUEST_LIMITS.note} />
      <Honeypot />

      <FormError message={error} />
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? 'Invio…' : 'Richiedi un invito'}
      </button>
    </form>
  )
}

export const AdminAccessRequestForm = () => {
  const { form, pending, done } = useSubmission(requestAdminAccessAction)
  if (done) {
    return (
      <output className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <span>Richiesta ricevuta.</span>
        <span className="text-muted-foreground">
          Se manca l’account amministratore, il link per crearlo arriverà via email. Scade dopo {durationInItalian(ADMIN_ACCESS_TTL_MS)}.
        </span>
      </output>
    )
  }
  return (
    <form {...form} className="flex flex-col gap-4">
      <Honeypot />
      <button type="submit" disabled={pending} className={PRIMARY_BUTTON}>
        {pending ? 'Invio…' : 'Sono l’amministratore'}
      </button>
    </form>
  )
}
