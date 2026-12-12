'use client'

import { useRef, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { PasswordInput, PasswordInputControl, PasswordInputToggle } from '@ui-sdk/react/password-input'
import { ArrowRight, Eye, EyeOff } from 'lucide-react'
import { cn } from '@/lib/utils'
import { signIn, signUp } from '@/lib/auth-client'
import { ACCOUNT_SUSPENDED, INVITE_REQUIRED, PASSWORD_LIMITS, WRONG_CREDENTIALS } from '@/lib/accounts/credentials'
import { field, type AccountResult } from '@/lib/accounts/forms'
import { fullName } from '@/lib/accounts/profile'
import { ACCOUNT_PATHS, inItalian, VERIFICATION_LINK_TTL_MS } from '@/lib/accounts/routes'
import { HOME_PATH } from '@/lib/channels/routes'
import {
  AuthCard,
  FIELD_CLASS,
  FieldLabel,
  FormError,
  LINK_CLASS,
  NameFields,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
} from '@/components/account/form-ui'

const TOO_MANY_REQUESTS = 'Troppi tentativi. Aspetta un momento e riprova.'

// Better Auth errors carry `code`; OAuth ones (an expired signed query) carry `error`.
function errorCode(error: { code?: string; error?: unknown; status?: number } | null | undefined): string | undefined {
  return (
    error?.code ?? (typeof error?.error === 'string' ? error.error : undefined) ?? (error?.status === 429 ? 'TOO_MANY_REQUESTS' : undefined)
  )
}

const LINK_LIFETIME = inItalian(VERIFICATION_LINK_TTL_MS)

type SendVerification = (formData: FormData) => Promise<AccountResult>

function sendVerification(send: SendVerification, email: string, password: string, oauthQuery?: string | null) {
  const form = new FormData()
  form.set('email', email)
  form.set('password', password)
  if (oauthQuery) form.set('oauthQuery', oauthQuery)
  return send(form)
}

interface SignInFormProps {
  oauthQuery: string | null
  notice: string | null
  sendVerificationLink: SendVerification
}

type Unverified = { email: string; state: 'sending' | 'sent' | 'error'; error?: string }

export function SignInForm({ oauthQuery, notice, sendVerificationLink }: SignInFormProps) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [unverified, setUnverified] = useState<Unverified | null>(null)
  const [isPending, setIsPending] = useState(false)
  // Kept only in memory, to send the link again without asking for the password twice.
  const credentials = useRef<{ email: string; password: string } | null>(null)

  async function sendLink() {
    const current = credentials.current
    if (!current) return
    setUnverified({ email: current.email, state: 'sending' })
    const result = await sendVerification(sendVerificationLink, current.email, current.password, oauthQuery).catch((): AccountResult => ({
      ok: false,
      error: 'Invio non riuscito, riprova tra poco.',
    }))
    if (result.ok) setUnverified({ email: current.email, state: 'sent' })
    else setUnverified({ email: current.email, state: 'error', error: result.error })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setUnverified(null)
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const email = field(form, 'email')
    const password = String(form.get('password') ?? '')

    const result = await signIn.email({ email, password })
    if (result.error) {
      const code = errorCode(result.error)
      setIsPending(false)
      if (code === 'EMAIL_NOT_VERIFIED') {
        credentials.current = { email, password }
        await sendLink()
      } else if (code === 'BANNED_USER') {
        setError(ACCOUNT_SUSPENDED)
      } else if (code === 'TOO_MANY_REQUESTS') {
        setError(TOO_MANY_REQUESTS)
      } else if (code === 'invalid_signature') {
        setError('La richiesta di autorizzazione è scaduta. Avvia di nuovo la connessione dall’applicazione.')
      } else {
        setError(WRONG_CREDENTIALS)
      }
      return
    }
    credentials.current = null
    // The OAuth plugin follows the redirect itself.
    if (result.data && 'redirect' in result.data && result.data.redirect && 'url' in result.data && result.data.url) return
    router.push(HOME_PATH)
    router.refresh()
  }

  return (
    <AuthCard title="Accedi a Bacheca" subtitle={oauthQuery ? 'Autorizzazione agente' : undefined}>
      {notice && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" required autoComplete="email" placeholder="nome@azienda.it" className={FIELD_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <PasswordControl />
        </div>

        <FormError message={error} />
        {unverified && <UnverifiedNotice unverified={unverified} onResend={sendLink} />}

        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? (
            'Accesso…'
          ) : (
            <>
              Accedi <ArrowRight aria-hidden size={17} />
            </>
          )}
        </button>
      </form>

      <Link href={ACCOUNT_PATHS.requestInvite} className={cn(LINK_CLASS, 'w-fit text-sm')}>
        Richiedi un invito
      </Link>
    </AuthCard>
  )
}

function UnverifiedNotice({ unverified, onResend }: { unverified: Unverified; onResend: () => void }) {
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm leading-relaxed">
      <p>Prima di entrare devi confermare il tuo indirizzo email.</p>
      <p aria-live="polite">
        {unverified.state === 'sending' && 'Invio del link di conferma…'}
        {unverified.state === 'sent' && (
          <>
            Link di attivazione inviato a <strong className="font-medium">{unverified.email}</strong>. Scade tra {LINK_LIFETIME}.
          </>
        )}
        {unverified.state === 'error' && (
          <span className="text-destructive">{unverified.error ?? 'Invio non riuscito, riprova tra poco.'}</span>
        )}
      </p>
      {(unverified.state === 'sent' || unverified.state === 'error') && (
        <button type="button" onClick={onResend} className={`${SECONDARY_BUTTON} self-start`}>
          Invia di nuovo il link
        </button>
      )}
    </div>
  )
}

const SIGN_UP_ERRORS: Record<string, string> = {
  [INVITE_REQUIRED.code]: 'Questo invito non è più valido. Chiedine uno nuovo.',
  PASSWORD_TOO_SHORT: `La password deve avere almeno ${PASSWORD_LIMITS.minLength} caratteri.`,
  PASSWORD_TOO_LONG: 'La password è troppo lunga.',
  INVALID_EMAIL: 'Indirizzo email non valido.',
  TOO_MANY_REQUESTS,
}

export function SignUpForm({ invite, sendVerificationLink }: { invite: { token: string; email: string }; sendVerificationLink: SendVerification }) {
  const [error, setError] = useState<{ message: string; needsInvite: boolean } | null>(null)
  const [sent, setSent] = useState<{ to: string; error?: string } | null>(null)
  const [isPending, setIsPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')

    // inviteToken is not a user field: the server checks it before anything else and claims the invite.
    const extra = { inviteToken: invite.token }
    const result = await signUp.email({
      email: invite.email,
      password,
      name: fullName(field(form, 'firstName'), field(form, 'lastName')),
      ...extra,
    })
    if (result.error) {
      setIsPending(false)
      const code = errorCode(result.error)
      setError({
        message: (code && SIGN_UP_ERRORS[code]) || 'Non è stato possibile creare l’account. Controlla i dati e riprova.',
        needsInvite: code === INVITE_REQUIRED.code,
      })
      return
    }
    const sendResult = await sendVerification(sendVerificationLink, invite.email, password).catch((): AccountResult => ({
      ok: false,
      error: 'Invio non riuscito.',
    }))
    setIsPending(false)
    setSent({ to: invite.email, ...(sendResult.ok ? {} : { error: sendResult.error }) })
  }

  if (sent) {
    return (
      <AuthCard title="Controlla la tua email">
        <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
          {sent.error ? (
            <p className="text-destructive">
              L’account per <strong className="font-medium">{sent.to}</strong> è stato creato. {sent.error}
            </p>
          ) : (
            <p>
              Link di attivazione inviato a <strong className="font-medium">{sent.to}</strong>.
            </p>
          )}
          <p className="text-muted-foreground">Il link scade tra {LINK_LIFETIME}.</p>
          <Link href={ACCOUNT_PATHS.signIn} className={LINK_CLASS}>
            Vai all’accesso
          </Link>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard title="Crea il tuo account">
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" value={invite.email} readOnly aria-describedby="email-hint" className={FIELD_CLASS} />
          <p id="email-hint" className="text-xs text-muted-foreground">
            L’invito vale solo per questo indirizzo.
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <NameFields />
        </div>
        <PasswordField />

        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error.message}{' '}
            {error.needsInvite && (
              <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
                Richiedi un invito
              </Link>
            )}
          </p>
        )}

        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? 'Creazione…' : 'Crea account'}
        </button>
      </form>
      <Link href={ACCOUNT_PATHS.signIn} className={cn(LINK_CLASS, 'w-fit text-sm')}>
        Accedi
      </Link>
    </AuthCard>
  )
}

function PasswordControl({ create = false }: { create?: boolean }) {
  return (
    <PasswordInput className="relative" name="password" required autoComplete={create ? 'new-password' : 'current-password'}>
      <PasswordInputControl
        id="password"
        maxLength={PASSWORD_LIMITS.maxLength}
        minLength={create ? PASSWORD_LIMITS.minLength : undefined}
        aria-describedby={create ? 'password-hint' : undefined}
        className={FIELD_CLASS + ' pr-11'}
      />
      <PasswordInputToggle aria-label="Mostra password" className="icon-btn absolute top-1/2 right-1.5 -translate-y-1/2">
        {(state) => (state.visible ? <EyeOff /> : <Eye />)}
      </PasswordInputToggle>
    </PasswordInput>
  )
}

function PasswordField() {
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="password">Password</FieldLabel>
      <PasswordControl create />
      <p id="password-hint" className="text-xs text-muted-foreground">
        Almeno {PASSWORD_LIMITS.minLength} caratteri.
      </p>
    </div>
  )
}
