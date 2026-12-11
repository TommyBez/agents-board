'use client'

import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { signIn, signUp } from '@/lib/auth-client'
import { signedOAuthQuery } from '@/lib/app-url'
import { reclaimAdminAccountAction, requestAdminAccessAction, resendVerificationLink, type VerificationLinkResult } from '@/app/account-actions'
import { AuthCard, FIELD_CLASS, FieldLabel, FormError, LINK_CLASS, PRIMARY_BUTTON, SECONDARY_BUTTON } from '@/components/onboarding/form-ui'
import { useFormAction } from '@/components/onboarding/use-form-action'

// Where the verification link lands: onboarding sends finished profiles on to the board.
const VERIFY_CALLBACK = '/onboarding'

// Better Auth errors carry `code`; OAuth ones (an expired signed query) carry `error`.
function errorCode(error: { code?: string; error?: unknown; status?: number } | null | undefined): string | undefined {
  return error?.code ?? (typeof error?.error === 'string' ? error.error : undefined) ?? (error?.status === 429 ? 'TOO_MANY_REQUESTS' : undefined)
}

interface SignInFormProps {
  /** True when the page carries a signed OAuth query: Better Auth continues the authorization after sign-in. */
  oauth: boolean
  notice?: string | null
}

type Unverified = { email: string; state: 'sending' | 'sent' | 'admin' | 'error'; error?: string }

export function SignInForm({ oauth, notice }: SignInFormProps) {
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
    let result: VerificationLinkResult
    try {
      const form = new FormData()
      form.set('email', current.email)
      form.set('password', current.password)
      const query = oauth ? signedOAuthQuery(window.location.search) : null
      if (query) form.set('oauthQuery', query)
      result = await resendVerificationLink(form)
    } catch {
      result = { ok: false, error: 'Invio non riuscito, riprova tra poco.' }
    }
    if (result.adminReclaim) setUnverified({ email: current.email, state: 'admin' })
    else if (result.ok) setUnverified({ email: current.email, state: 'sent' })
    else setUnverified({ email: current.email, state: 'error', error: result.error })
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setUnverified(null)
    setIsPending(true)
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')

    // In an OAuth authorization the auth client adds the signed query (oauth_query) to this request,
    // and the server answers with where the authorization continues.
    const result = await signIn.email({ email, password })
    if (result.error) {
      const code = errorCode(result.error)
      setIsPending(false)
      if (code === 'EMAIL_NOT_VERIFIED') {
        credentials.current = { email, password }
        await sendLink()
      } else if (code === 'BANNED_USER') {
        setError('Il tuo account è sospeso. Per informazioni contatta l’amministratore della bacheca.')
      } else if (code === 'TOO_MANY_REQUESTS') {
        setError('Troppi tentativi. Aspetta un momento e riprova.')
      } else if (code === 'invalid_signature') {
        setError('La richiesta di autorizzazione è scaduta. Avvia di nuovo la connessione dall’applicazione.')
      } else {
        setError('Email o password non corrette.')
      }
      return
    }
    credentials.current = null
    // { redirect: true, url }: the auth client navigates there itself (the next OAuth step).
    if (result.data && 'redirect' in result.data && result.data.redirect && 'url' in result.data && result.data.url) return
    router.push('/c/generale')
    router.refresh()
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
        {unverified && <UnverifiedNotice unverified={unverified} onResend={sendLink} />}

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

function UnverifiedNotice({ unverified, onResend }: { unverified: Unverified; onResend: () => void }) {
  if (unverified.state === 'admin') {
    return (
      <div role="alert" className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm leading-relaxed">
        <p>
          Questo è l’account dell’amministratore e il suo indirizzo email non è ancora confermato. Per attivarlo serve il link di accesso
          dell’amministratore: con quello imposti anche la password.
        </p>
        <Link href="/sign-up/admin" className={LINK_CLASS}>
          Richiedi il link di accesso
        </Link>
      </div>
    )
  }
  return (
    <div role="alert" className="flex flex-col gap-2 rounded-md border border-border bg-card p-3 text-sm leading-relaxed">
      <p>Prima di entrare devi confermare il tuo indirizzo email.</p>
      <p aria-live="polite">
        {unverified.state === 'sending' && 'Invio del link di conferma…'}
        {unverified.state === 'sent' && (
          <>
            Ti abbiamo inviato un link a <strong className="font-medium">{unverified.email}</strong>: aprilo per attivare l’account. Vale un’ora.
          </>
        )}
        {unverified.state === 'error' && <span className="text-destructive">{unverified.error ?? 'Invio non riuscito, riprova tra poco.'}</span>}
      </p>
      {(unverified.state === 'sent' || unverified.state === 'error') && (
        <button type="button" onClick={onResend} className={`${SECONDARY_BUTTON} self-start`}>
          Invia di nuovo il link
        </button>
      )}
    </div>
  )
}

interface SignUpFormProps {
  /** The invite the page was opened from; the email is fixed. */
  invite: { token: string; email: string }
  card: { title: string; subtitle?: string; footer?: ReactNode }
}

const SIGN_UP_ERRORS: Record<string, string> = {
  INVITE_REQUIRED: 'Questo invito non è più valido. Chiedine uno nuovo.',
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
    const firstName = String(form.get('firstName') ?? '').trim()
    const lastName = String(form.get('lastName') ?? '').trim()
    const password = String(form.get('password') ?? '')

    // inviteToken is not a user field: the server checks it before anything else and claims the invite.
    const extra = { inviteToken: invite.token }
    const result = await signUp.email({
      email: invite.email,
      password,
      name: `${firstName} ${lastName}`,
      callbackURL: VERIFY_CALLBACK,
      ...extra,
    })
    setIsPending(false)
    if (result.error) {
      const code = errorCode(result.error)
      setError({ message: (code && SIGN_UP_ERRORS[code]) || 'Non è stato possibile creare l’account. Controlla i dati e riprova.', needsInvite: code === 'INVITE_REQUIRED' })
      return
    }
    setSentTo(invite.email)
  }

  if (sentTo) {
    return (
      <AuthCard title="Controlla la tua email">
        <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
          <p>
            Stiamo inviando un link di conferma a <strong className="font-medium">{sentTo}</strong>. Aprilo per attivare l’account: ti porterà
            direttamente a completare il profilo.
          </p>
          <p className="text-muted-foreground">
            Il link vale un’ora. Se non arriva o scade, accedi con email e password: ti diremo se l’invio è riuscito e potrai chiederne un altro.
          </p>
          <Link href="/sign-in" className={LINK_CLASS}>
            Vai all’accesso
          </Link>
        </div>
      </AuthCard>
    )
  }

  return (
    <AuthCard title={card.title} subtitle={card.subtitle}>
      <form onSubmit={handleSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" value={invite.email} readOnly aria-describedby="email-hint" className={FIELD_CLASS} />
          <p id="email-hint" className="text-xs text-muted-foreground">
            L’invito vale solo per questo indirizzo.
          </p>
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
        <PasswordField />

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
      {card.footer}
    </AuthCard>
  )
}

function PasswordField({ label = 'Password' }: { label?: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="password">{label}</FieldLabel>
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
  )
}

/** «Sono l’amministratore»: asks for the access link. The answer is the same whatever happened. */
export function AdminAccessRequestForm() {
  const [state, onSubmit, isPending] = useFormAction(requestAdminAccessAction)
  if (state?.ok) {
    return (
      <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed text-pretty">
        <p>Richiesta ricevuta.</p>
        <p className="text-muted-foreground">
          Se l’account amministratore non è ancora attivo, all’indirizzo email dell’amministratore arriva un link per impostare la password. Il link
          vale un’ora; se non lo trovi, controlla lo spam o riprova tra qualche minuto.
        </p>
      </div>
    )
  }
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4">
      {/* Honeypot: hidden from people and assistive tech, bots tend to fill it. */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label htmlFor="website">Sito web</label>
        <input id="website" name="website" type="text" tabIndex={-1} autoComplete="off" />
      </div>
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Invio…' : 'Sono l’amministratore'}
      </button>
    </form>
  )
}

/** With the access link, when an unverified account already has the administrator's address. */
export function AdminReclaimForm({ token, email }: { token: string; email: string }) {
  const [state, onSubmit, isPending] = useFormAction(reclaimAdminAccountAction)
  if (state?.ok) {
    return (
      <AuthCard title="Password impostata">
        <div role="status" className="flex flex-col gap-3 text-sm leading-relaxed">
          <p>L’account amministratore è attivo. Accedi con la nuova password.</p>
          <Link href="/sign-in" className={LINK_CLASS}>
            Vai all’accesso
          </Link>
        </div>
      </AuthCard>
    )
  }
  return (
    <AuthCard
      title="Imposta la password dell’amministratore"
      subtitle="Esiste già un account non confermato con questo indirizzo. Imposta una nuova password: l’account diventa tuo, viene confermato e ogni sessione aperta su di esso viene chiusa."
    >
      <form onSubmit={onSubmit} className="flex flex-col gap-4">
        <input type="hidden" name="token" value={token} />
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="email">Email</FieldLabel>
          <Input id="email" name="email" type="email" value={email} readOnly autoComplete="username" className={FIELD_CLASS} />
        </div>
        <PasswordField label="Nuova password" />
        <FormError message={state?.error} />
        <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
          {isPending ? 'Salvataggio…' : 'Imposta la password'}
        </button>
      </form>
    </AuthCard>
  )
}
