'use client'

import { Input } from '@ui-sdk/react/input'
import { createOTPInputController, OTPInput, OTPInputGroup, OTPInputSlot } from '@ui-sdk/react/otp-input'
import { ArrowRight, MailCheck } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'

import {
  ACCOUNT_SUSPENDED,
  EMAIL_MAX_LENGTH,
  EMAIL_UNAVAILABLE,
  INVITE_REQUIRED,
  normalizeEmail,
  SIGN_IN_CODE,
} from '@/lib/accounts/credentials'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { authClient } from '@/lib/auth-client'
import { durationInItalian } from '@/lib/dates'

import { AuthCard, FIELD_CLASS, FieldLabel, FormError, InvalidInvite, LINK_CLASS, PRIMARY_BUTTON } from './form-ui'

const duration = durationInItalian(SIGN_IN_CODE.expiresInSeconds * 1000)
const tooMany = 'Troppi tentativi. Attendi prima di riprovare.'
const errors: Record<string, string> = {
  [INVITE_REQUIRED.code]: INVITE_REQUIRED.message,
  [ACCOUNT_SUSPENDED.code]: ACCOUNT_SUSPENDED.message,
  [EMAIL_UNAVAILABLE.code]: 'Al momento non possiamo inviare codici. Riprova tra poco o contatta l’amministratore.',
  INVALID_EMAIL: 'Controlla l’indirizzo email.',
  INVALID_OTP: 'Il codice non è valido. Controlla l’ultima email ricevuta o richiedi un nuovo codice.',
  OTP_EXPIRED: 'Il codice è scaduto. Richiedine uno nuovo.',
  TOO_MANY_ATTEMPTS: 'Hai esaurito i tentativi. Richiedi un nuovo codice.',
  TOO_MANY_REQUESTS: tooMany,
  invalid_signature: 'La richiesta di autorizzazione è scaduta. Riapri il collegamento dall’applicazione.',
}

interface AuthFormProps {
  next: string
  authorizingAgent?: boolean
  invite?: { token: string; email: string; inviter: string | null }
}

export const AuthForm = ({ next, authorizingAgent, invite }: AuthFormProps) => {
  const router = useRouter()
  const [email, setEmail] = useState(invite?.email ?? '')
  const [codeSent, setCodeSent] = useState(false)
  const [pending, setPending] = useState<'send' | 'verify' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invalidInvite, setInvalidInvite] = useState(false)
  const [notice, setNotice] = useState('')
  const [otp, setOtp] = useState('')
  const [controller] = useState(createOTPInputController)
  const [retryAt, setRetryAt] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const busy = Boolean(pending)
  const [limited, setLimited] = useState<'send' | 'verify' | null>(null)
  const sendingLimited = limited === 'send' && seconds > 0
  const verifyingLimited = limited === 'verify' && seconds > 0
  const requestOptions = (step: 'send' | 'verify') => ({
    ...(invite ? { body: { inviteToken: invite.token } } : {}),
    onError: ({ response }: { response: Response }) => {
      if (response.status !== 429) {
        return
      }
      const delay = Number(response.headers.get('Retry-After'))
      if (!Number.isFinite(delay) || delay <= 0) {
        return
      }
      const wait = Math.ceil(delay) + 1
      setLimited(step)
      setSeconds(wait)
      setRetryAt(Date.now() + wait * 1000)
    },
  })

  const showFailure = (failure: { code?: string; status: number; error?: unknown }) => {
    const code = failure.code ?? (typeof failure.error === 'string' ? failure.error : '')
    if (invite && code === INVITE_REQUIRED.code) {
      return setInvalidInvite(true)
    }
    if (failure.status === 429) {
      return setError(tooMany)
    }
    setError(errors[code] ?? 'Non è stato possibile continuare. Riprova tra poco.')
  }

  useEffect(() => {
    if (!retryAt) {
      return
    }
    const interval = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) {
        clearInterval(interval)
        setLimited(null)
        setError((message) => (message === tooMany ? null : message))
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [retryAt])

  const sendCode = async () => {
    if (busy || sendingLimited || verifyingLimited) {
      return
    }
    setError(null)
    setNotice('')
    setPending('send')
    const address = normalizeEmail(email)
    try {
      const { error: failure } = await authClient.emailOtp.sendVerificationOtp({
        email: address,
        type: 'sign-in',
        fetchOptions: requestOptions('send'),
      })
      if (failure) {
        return showFailure(failure)
      }
      setEmail(address)
      setOtp('')
      setCodeSent(true)
      if (codeSent) {
        controller.focus()
      }
      setNotice(codeSent ? 'Nuovo codice richiesto. Usa solo il più recente.' : '')
      setRetryAt(Date.now() + SIGN_IN_CODE.resendInSeconds * 1000)
      setSeconds(SIGN_IN_CODE.resendInSeconds)
    } catch {
      setError('Invio non riuscito. Controlla la connessione e riprova.')
    } finally {
      setPending(null)
    }
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy || verifyingLimited) {
      return
    }
    if (!codeSent) {
      return sendCode()
    }
    if (otp.length !== SIGN_IN_CODE.length) {
      return
    }
    setError(null)
    setNotice('')
    setPending('verify')
    try {
      const { data, error: failure } = await authClient.signIn.emailOtp({ email, otp, fetchOptions: requestOptions('verify') })
      if (failure) {
        showFailure(failure)
        setOtp('')
        setPending(null)
        controller.focus()
        return
      }
      if (data && 'redirect' in data && data.redirect && 'url' in data && data.url) {
        return
      }
      router.replace(next)
      router.refresh()
    } catch {
      setError('Accesso non confermato. Controlla la connessione e riprova.')
      setPending(null)
    }
  }

  const changeEmail = () => {
    setCodeSent(false)
    setError(null)
    setNotice('')
    setOtp('')
  }

  if (invalidInvite) {
    return <InvalidInvite />
  }

  if (!codeSent) {
    const signInTitle = authorizingAgent ? 'Accedi per collegare l’agente' : 'Accedi a T-Board'
    const sendLabel = sendingLimited || verifyingLimited ? `Riprova tra ${seconds} s` : 'Invia il codice'
    return (
      <AuthCard
        step={invite ? 1 : undefined}
        title={invite ? 'Hai un invito a T-Board' : signInTitle}
        subtitle={
          invite?.inviter && (
            <>
              <strong className="text-foreground font-semibold wrap-anywhere">{invite.inviter}</strong> ti ha invitato a collaborare.
            </>
          )
        }
      >
        <form onSubmit={submit} className="flex flex-col gap-5">
          <div className="flex min-w-0 flex-col gap-1.5">
            <FieldLabel htmlFor="email">{invite ? 'Email dell’invito' : 'Email'}</FieldLabel>
            <Input
              id="email"
              name="email"
              type="email"
              required
              maxLength={EMAIL_MAX_LENGTH}
              autoComplete="email"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="nome@azienda.it"
              value={email}
              readOnly={Boolean(invite) || busy}
              onChange={(event) => {
                setEmail(event.currentTarget.value)
                setError(null)
              }}
              className={FIELD_CLASS}
            />
          </div>
          <FormError message={error} />
          <button type="submit" disabled={busy || sendingLimited || verifyingLimited} className={PRIMARY_BUTTON}>
            {busy ? 'Invio…' : sendLabel} <ArrowRight aria-hidden />
          </button>
        </form>
        {!invite && <FirstAccess />}
      </AuthCard>
    )
  }

  const confirmLabel = invite || authorizingAgent ? 'Verifica e continua' : 'Accedi'
  const verifyLabel = verifyingLimited ? `Riprova tra ${seconds} s` : confirmLabel
  const resendLabel = seconds ? `Invia di nuovo tra ${seconds} s` : 'Invia un nuovo codice'

  return (
    <AuthCard
      step={invite ? 2 : undefined}
      title="Controlla la tua email"
      subtitle={
        <>
          {invite ? 'Codice inviato a ' : 'Se hai un account, riceverai un codice a '}
          <strong className="text-foreground font-semibold wrap-anywhere">{email}</strong>.
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-5">
        <div className="flex min-w-0 flex-col gap-2.5">
          <div className="flex items-center justify-between gap-2">
            <FieldLabel htmlFor="otp">Codice a {SIGN_IN_CODE.length} cifre</FieldLabel>
            {!invite && (
              <button type="button" className={`${LINK_CLASS} text-sm`} disabled={busy} onClick={changeEmail}>
                Cambia email
              </button>
            )}
          </div>
          <OTPInput
            id="otp"
            name="otp"
            controller={controller}
            autoFocus
            required
            maxLength={SIGN_IN_CODE.length}
            value={otp}
            onValueChange={(value) => {
              setOtp(value)
              setError(null)
            }}
            readOnly={busy}
            aria-invalid={Boolean(error)}
            aria-describedby="otp-help"
            className="min-w-0"
          >
            <OTPInputGroup
              className="grid gap-1.5 sm:gap-2.5"
              style={{ gridTemplateColumns: `repeat(${SIGN_IN_CODE.length}, minmax(0, 1fr))` }}
            >
              {Array.from({ length: SIGN_IN_CODE.length }, (_, index) => (
                <OTPInputSlot
                  key={index}
                  index={index}
                  className="border-input bg-card data-active:border-primary data-active:ring-primary/20 grid h-14 place-items-center rounded-lg border font-mono text-2xl font-medium shadow-xs data-active:ring-2"
                />
              ))}
            </OTPInputGroup>
          </OTPInput>
          <FormError message={error} />
          {notice && (
            <output className="text-primary flex items-center gap-2 text-sm">
              <MailCheck size={16} aria-hidden />
              {notice}
            </output>
          )}
        </div>
        <button type="submit" disabled={busy || verifyingLimited || otp.length !== SIGN_IN_CODE.length} className={PRIMARY_BUTTON}>
          {pending === 'verify' ? 'Verifica…' : verifyLabel} <ArrowRight aria-hidden />
        </button>
      </form>
      <div className="text-muted-foreground text-sm leading-relaxed">
        <p id="otp-help">Il codice vale {duration}.</p>
        <button
          type="button"
          className={`${LINK_CLASS} disabled:text-muted-foreground min-h-9`}
          disabled={busy || seconds > 0}
          onClick={sendCode}
        >
          {pending === 'send' ? 'Invio…' : resendLabel}
        </button>
      </div>
    </AuthCard>
  )
}

const FirstAccess = () => (
  <p className="text-muted-foreground text-sm">
    Non hai un invito?{' '}
    <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
      Richiedilo
    </Link>
  </p>
)
