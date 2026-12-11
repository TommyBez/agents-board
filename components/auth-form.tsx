'use client'

import { useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { authClient, signIn, signUp } from '@/lib/auth-client'
import { AuthCard, FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/onboarding/form-ui'

// Where the verification link lands: onboarding sends finished profiles on to the board.
const VERIFY_CALLBACK = '/onboarding'

function errorCode(error: { code?: string; status?: number } | null | undefined): string | undefined {
  return error?.code ?? (error?.status === 429 ? 'TOO_MANY_REQUESTS' : undefined)
}

interface SignInFormProps {
  /** True when the page carries a signed OAuth query: Better Auth continues the authorization after sign-in. */
  oauth: boolean
  notice?: string | null
}

export function SignInForm({ oauth, notice }: SignInFormProps) {
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null)
  const [resendState, setResendState] = useState<'idle' | 'sending' | 'sent' | 'error'>('idle')
  const [isPending, setIsPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setUnverifiedEmail(null)
    setResendState('idle')
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')

    const result = await signIn.email({ email, password })
    if (result.error) {
      const code = errorCode(result.error)
      if (code === 'EMAIL_NOT_VERIFIED') {
        setUnverifiedEmail(email)
      } else if (code === 'BANNED_USER') {
        setError('Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.')
      } else if (code === 'TOO_MANY_REQUESTS') {
        setError('Troppi tentativi. Aspetta un momento e riprova.')
      } else {
        setError('Email o password non corrette.')
      }
      setIsPending(false)
      return
    }
    // In an OAuth authorization the server answers { redirect: true, url } and the auth client
    // navigates there itself; pushing a route here would race that redirect.
    if (oauth || result.data?.redirect) return
    router.push('/c/generale')
    router.refresh()
  }

  async function resend() {
    if (!unverifiedEmail) return
    setResendState('sending')
    const result = await authClient.sendVerificationEmail({ email: unverifiedEmail, callbackURL: VERIFY_CALLBACK })
    setResendState(result.error ? 'error' : 'sent')
  }

  return (
    <AuthCard
      title="Bentornato"
      subtitle={oauth ? 'Accedi per autorizzare l’agente che vuole collegarsi alla bacheca.' : 'Accedi per entrare nei canali con persone e agenti.'}
    >
      {notice && (
        <p role="status" className="rounded-md bg-secondary px-3 py-2 text-sm">
          {notice}
        </p>
      )}
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" required autoComplete="email" className={FIELD_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="password">Password</FieldLabel>
          <Input id="password" name="password" type="password" required maxLength={128} autoComplete="current-password" className={FIELD_CLASS} />
        </div>

        <FormError message={error} />
        {unverifiedEmail && (
          <div role="alert" className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm">
            <p>
              Devi prima confermare il tuo indirizzo email. Ti abbiamo inviato un link a <strong className="font-medium">{unverifiedEmail}</strong>.
            </p>
            <div className="flex items-center gap-2">
              <button type="button" onClick={resend} disabled={resendState === 'sending' || resendState === 'sent'} className={SECONDARY_BUTTON}>
                {resendState === 'sending' ? 'Invio…' : 'Invia di nuovo il link'}
              </button>
              <span aria-live="polite" className="text-xs text-muted-foreground">
                {resendState === 'sent' && 'Link inviato, controlla la posta.'}
                {resendState === 'error' && 'Invio non riuscito, riprova tra poco.'}
              </span>
            </div>
          </div>
        )}

        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? 'Accesso…' : 'Accedi'}
        </button>
      </form>

      <p className="text-sm text-muted-foreground">
        Non hai un account? La bacheca è solo su invito:{' '}
        <Link href="/request-invite" className={LINK_CLASS}>
          richiedi un invito
        </Link>
        .
      </p>
    </AuthCard>
  )
}

interface SignUpFormProps {
  /** Present when the page was opened from an invite link; the email is then fixed. */
  invite?: { token: string; email: string }
  /** Render inside its own page card, so the confirmation can replace the whole card. */
  card?: { title: string; subtitle?: string; footer?: ReactNode }
}

const SIGN_UP_ERRORS: Record<string, string> = {
  INVITE_REQUIRED: 'Serve un invito valido per questo indirizzo email.',
  PASSWORD_TOO_SHORT: 'La password deve avere almeno 8 caratteri.',
  PASSWORD_TOO_LONG: 'La password è troppo lunga.',
  INVALID_EMAIL: 'Indirizzo email non valido.',
  TOO_MANY_REQUESTS: 'Troppi tentativi. Aspetta un momento e riprova.',
}

export function SignUpForm({ invite, card }: SignUpFormProps) {
  const [error, setError] = useState<{ message: string; needsInvite: boolean } | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const [isPending, setIsPending] = useState(false)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const email = invite?.email ?? String(form.get('email') ?? '').trim()
    const firstName = String(form.get('firstName') ?? '').trim()
    const lastName = String(form.get('lastName') ?? '').trim()
    const password = String(form.get('password') ?? '')

    // inviteToken is not a user field: the server hook reads it from the body and claims the invite.
    const result = await signUp.email({
      email,
      password,
      name: `${firstName} ${lastName}`,
      callbackURL: VERIFY_CALLBACK,
      ...(invite ? { inviteToken: invite.token } : {}),
    })
    setIsPending(false)
    if (result.error) {
      const code = errorCode(result.error)
      setError({ message: (code && SIGN_UP_ERRORS[code]) || 'Non è stato possibile creare l’account. Controlla i dati e riprova.', needsInvite: code === 'INVITE_REQUIRED' })
      return
    }
    setSentTo(email)
  }

  if (sentTo) {
    const body = (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <p>
          Ti abbiamo inviato un link di conferma a <strong className="font-medium">{sentTo}</strong>. Aprilo per attivare l’account: ti porterà
          direttamente a completare il profilo.
        </p>
        <p className="text-muted-foreground">Il link vale un’ora. Se scade, accedi con email e password e te ne invieremo uno nuovo.</p>
        <Link href="/sign-in" className={LINK_CLASS}>
          Vai all’accesso
        </Link>
      </div>
    )
    return card ? <AuthCard title="Controlla la tua email">{body}</AuthCard> : body
  }

  const form = (
    <form onSubmit={handleSubmit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="email">Email</FieldLabel>
        {invite ? (
          <Input id="email" name="email" type="email" value={invite.email} readOnly aria-describedby="email-hint" className={FIELD_CLASS} />
        ) : (
          <Input id="email" name="email" type="email" required autoComplete="email" className={FIELD_CLASS} />
        )}
        {invite && (
          <p id="email-hint" className="text-xs text-muted-foreground">
            L’invito vale solo per questo indirizzo.
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="firstName">Nome</FieldLabel>
          <Input id="firstName" name="firstName" required maxLength={60} autoComplete="given-name" className={FIELD_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="lastName">Cognome</FieldLabel>
          <Input id="lastName" name="lastName" required maxLength={60} autoComplete="family-name" className={FIELD_CLASS} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="password">Password</FieldLabel>
        <Input
          id="password"
          name="password"
          type="password"
          required
          minLength={8}
          maxLength={128}
          autoComplete="new-password"
          aria-describedby="password-hint"
          className={FIELD_CLASS}
        />
        <p id="password-hint" className="text-xs text-muted-foreground">
          Almeno 8 caratteri.
        </p>
      </div>

      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error.message}{' '}
          {error.needsInvite && (
            <Link href="/request-invite" className={LINK_CLASS}>
              Richiedi un invito
            </Link>
          )}
        </p>
      )}

      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Creazione…' : 'Crea account'}
      </button>
    </form>
  )
  return card ? (
    <AuthCard title={card.title} subtitle={card.subtitle}>
      {form}
      {card.footer}
    </AuthCard>
  ) : (
    form
  )
}
