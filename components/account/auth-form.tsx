'use client'

import { createOTPInputController, OTPInput, OTPInputGroup, OTPInputSlot } from '@ui-sdk/react/otp-input'
import { ArrowRight, MailCheck } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useMemo, useState } from 'react'

import { ACCOUNT_SUSPENDED, EMAIL_UNAVAILABLE, INVITE_REQUIRED, normalizeEmail, SIGN_IN_CODE } from '@/lib/accounts/credentials'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { authClient } from '@/lib/auth-client'
import { durationInItalian } from '@/lib/dates'

import { AuthCard, EMAIL_INPUT, FieldLabel, FormError, InvalidInvite, LINK_CLASS, PRIMARY_BUTTON, TextField } from './form-ui'

const tooMany = 'Troppi tentativi. Attendi prima di riprovare.'
const errors: Record<string, string> = {
  [INVITE_REQUIRED.code]: INVITE_REQUIRED.message,
  [ACCOUNT_SUSPENDED.code]: ACCOUNT_SUSPENDED.message,
  [EMAIL_UNAVAILABLE.code]: 'Al momento non possiamo inviare codici. Riprova tra poco o contatta l’amministratore.',
  INVALID_EMAIL: 'Controlla l’indirizzo email.',
  INVALID_OTP: 'Il codice non è valido. Controlla l’ultima email ricevuta o richiedi un nuovo codice.',
  OTP_EXPIRED: 'Il codice è scaduto. Richiedine uno nuovo.',
  TOO_MANY_ATTEMPTS: 'Hai esaurito i tentativi. Richiedi un nuovo codice.',
  invalid_signature: 'La richiesta di autorizzazione è scaduta. Riapri il collegamento dall’applicazione.',
}

type Request = 'send' | 'verify'

const useCooldown = (onElapsed: () => void) => {
  const [retryAt, setRetryAt] = useState(0)
  const [seconds, setSeconds] = useState(0)
  const [limited, setLimited] = useState<Request | null>(null)
  const announceElapsed = useEffectEvent(onElapsed)

  useEffect(() => {
    const tick = () => {
      const remaining = Math.max(0, Math.ceil((retryAt - Date.now()) / 1000))
      setSeconds(remaining)
      if (!remaining) {
        clearInterval(interval)
        setLimited(null)
        announceElapsed()
      }
    }
    const interval = retryAt ? setInterval(tick, 1000) : undefined
    return () => {
      clearInterval(interval)
    }
  }, [retryAt])

  const wait = (duration: number, request: Request | null = null) => {
    setSeconds(duration)
    setRetryAt(Date.now() + duration * 1000)
    setLimited(request)
  }
  return { seconds, limited, wait }
}

interface AuthFormProps {
  next: string
  authorizingAgent?: boolean
  invite?: { token: string; email: string; inviter: string | null }
}

export const AuthForm = ({ next, authorizingAgent = false, invite }: AuthFormProps) => {
  const router = useRouter()
  const [email, setEmail] = useState(invite?.email ?? '')
  const [codeSent, setCodeSent] = useState(false)
  const [codeResent, setCodeResent] = useState(false)
  const [otp, setOtp] = useState('')
  const [pending, setPending] = useState<Request | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invalidInvite, setInvalidInvite] = useState(false)
  const controller = useMemo(() => createOTPInputController(), [])
  const { seconds, limited, wait } = useCooldown(() => {
    setError((message) => (message === tooMany ? null : message))
  })
  const busy = pending !== null

  const begin = (request: Request) => {
    setError(null)
    setCodeResent(false)
    setPending(request)
    return {
      body: invite && { inviteToken: invite.token },
      onError: ({ response }: { response: Response }) => {
        const delay = Number(response.headers.get('Retry-After'))
        if (response.status === 429 && delay > 0) {
          wait(Math.ceil(delay) + 1, request)
        }
      },
    }
  }

  const showFailure = (failure: { code?: string; status: number; error?: unknown }) => {
    const code = failure.code ?? (typeof failure.error === 'string' ? failure.error : '')
    if (invite && code === INVITE_REQUIRED.code) {
      setInvalidInvite(true)
      return
    }
    setError(failure.status === 429 ? tooMany : (errors[code] ?? 'Non è stato possibile continuare. Riprova tra poco.'))
  }

  const sendCode = async () => {
    const fetchOptions = begin('send')
    const address = normalizeEmail(email)
    try {
      const { error: failure } = await authClient.emailOtp.sendVerificationOtp({ email: address, type: 'sign-in', fetchOptions })
      if (failure) {
        showFailure(failure)
      } else {
        setEmail(address)
        setOtp('')
        setCodeSent(true)
        setCodeResent(codeSent)
        wait(SIGN_IN_CODE.resendInSeconds)
        if (codeSent) {
          controller.focus()
        }
      }
    } catch {
      setError('Invio non riuscito. Controlla la connessione e riprova.')
    }
    setPending(null)
  }

  const verifyCode = async () => {
    const fetchOptions = begin('verify')
    try {
      const { data, error: failure } = await authClient.signIn.emailOtp({ email, otp, fetchOptions })
      if (failure) {
        showFailure(failure)
        setOtp('')
        setPending(null)
        controller.focus()
      } else if (!('redirect' in data && data.redirect === true)) {
        router.replace(next)
        router.refresh()
      }
    } catch {
      setError('Accesso non confermato. Controlla la connessione e riprova.')
      setPending(null)
    }
  }

  if (invalidInvite) {
    return <InvalidInvite />
  }

  const step = codeSent
    ? {
        request: 'verify',
        working: 'Verifica…',
        label: invite || authorizingAgent ? 'Verifica e continua' : 'Accedi',
        waiting: limited === 'verify',
        incomplete: otp.length !== SIGN_IN_CODE.length,
      }
    : { request: 'send', working: 'Invio…', label: 'Invia il codice', waiting: limited !== null, incomplete: false }
  const label = step.waiting ? `Riprova tra ${seconds} s` : step.label

  return (
    <AuthCard {...heading(codeSent ? email : null, authorizingAgent, invite)}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void (codeSent ? verifyCode() : sendCode())
        }}
        className="flex flex-col gap-5"
      >
        {codeSent ? (
          <div className="flex min-w-0 flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <FieldLabel htmlFor="otp">Codice a {SIGN_IN_CODE.length} cifre</FieldLabel>
              {!invite && (
                <button
                  type="button"
                  className={`${LINK_CLASS} text-sm`}
                  disabled={busy}
                  onClick={() => {
                    setCodeSent(false)
                    setError(null)
                  }}
                >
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
              aria-invalid={error !== null}
              aria-describedby="otp-help"
              className="min-w-0"
            >
              <CodeSlots />
            </OTPInput>
            <FormError message={error} />
            {codeResent && (
              <output className="text-primary flex items-center gap-2 text-sm">
                <MailCheck size={16} aria-hidden />
                Nuovo codice richiesto. Usa solo il più recente.
              </output>
            )}
          </div>
        ) : (
          <>
            <TextField
              label={invite ? 'Email dell’invito' : 'Email'}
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
              {...EMAIL_INPUT}
            />
            <FormError message={error} />
          </>
        )}
        <button type="submit" disabled={busy || step.waiting || step.incomplete} className={PRIMARY_BUTTON}>
          {pending === step.request ? step.working : label} <ArrowRight aria-hidden />
        </button>
      </form>
      {codeSent ? (
        <ResendCode pending={pending} seconds={seconds} resend={sendCode} />
      ) : (
        !invite && (
          <p className="text-muted-foreground text-sm">
            Non hai un invito?{' '}
            <Link href={ACCOUNT_PATHS.requestInvite} className={LINK_CLASS}>
              Richiedilo
            </Link>
          </p>
        )
      )}
    </AuthCard>
  )
}

const heading = (codeSentTo: string | null, authorizingAgent: boolean, invite: AuthFormProps['invite']) => {
  if (codeSentTo !== null) {
    return {
      step: invite && (2 as const),
      title: 'Controlla la tua email',
      subtitle: (
        <>
          {invite ? 'Codice inviato a ' : 'Se hai un account, riceverai un codice a '}
          <strong className="text-foreground font-semibold wrap-anywhere">{codeSentTo}</strong>.
        </>
      ),
    }
  }
  if (!invite) {
    return { title: authorizingAgent ? 'Accedi per collegare l’agente' : 'Accedi a T-Board' }
  }
  return {
    step: 1 as const,
    title: 'Hai un invito a T-Board',
    subtitle:
      invite.inviter === null ? undefined : (
        <>
          <strong className="text-foreground font-semibold wrap-anywhere">{invite.inviter}</strong> ti ha invitato a collaborare.
        </>
      ),
  }
}

const CodeSlots = () => (
  <OTPInputGroup className="grid gap-1.5 sm:gap-2.5" style={{ gridTemplateColumns: `repeat(${SIGN_IN_CODE.length}, minmax(0, 1fr))` }}>
    {Array.from({ length: SIGN_IN_CODE.length }, (_, index) => (
      <OTPInputSlot
        key={index}
        index={index}
        className="border-input bg-card data-active:border-primary data-active:ring-primary/20 grid h-14 place-items-center rounded-lg border font-mono text-2xl font-medium shadow-xs data-active:ring-2"
      />
    ))}
  </OTPInputGroup>
)

interface ResendCodeProps {
  pending: Request | null
  seconds: number
  resend: () => Promise<void>
}

const ResendCode = ({ pending, seconds, resend }: ResendCodeProps) => {
  const label = seconds ? `Invia di nuovo tra ${seconds} s` : 'Invia un nuovo codice'
  return (
    <div className="text-muted-foreground text-sm leading-relaxed">
      <p id="otp-help">Il codice vale {durationInItalian(SIGN_IN_CODE.expiresInSeconds * 1000)}.</p>
      <button
        type="button"
        className={`${LINK_CLASS} disabled:text-muted-foreground min-h-9`}
        disabled={pending !== null || seconds > 0}
        onClick={() => {
          void resend()
        }}
      >
        {pending === 'send' ? 'Invio…' : label}
      </button>
    </div>
  )
}
