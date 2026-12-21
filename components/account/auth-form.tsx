'use client'

import { Input } from '@ui-sdk/react/input'
import { createOTPInputController, OTPInput, OTPInputGroup, OTPInputSlot } from '@ui-sdk/react/otp-input'
import { ArrowRight, MailCheck } from 'lucide-react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useEffectEvent, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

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

type Request = 'send' | 'verify'

interface Invite {
  token: string
  email: string
  inviter: string | null
}

interface AuthFormProps {
  next: string
  authorizingAgent?: boolean
  invite?: Invite
}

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

  const start = (wait: number) => {
    setSeconds(wait)
    setRetryAt(Date.now() + wait * 1000)
  }
  const limit = (request: Request, response: Response) => {
    if (response.status !== 429) {
      return
    }
    const delay = Number(response.headers.get('Retry-After'))
    if (!Number.isFinite(delay) || delay <= 0) {
      return
    }
    setLimited(request)
    start(Math.ceil(delay) + 1)
  }
  return {
    seconds,
    requestsLimited: limited !== null && seconds > 0,
    verifyingLimited: limited === 'verify' && seconds > 0,
    start,
    limit,
  }
}

const emailHeading = (invite: Invite | undefined, authorizingAgent: boolean) => {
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

const codeHeading = (email: string, invite?: Invite) => ({
  step: invite ? (2 as const) : undefined,
  title: 'Controlla la tua email',
  subtitle: (
    <>
      {invite ? 'Codice inviato a ' : 'Se hai un account, riceverai un codice a '}
      <strong className="text-foreground font-semibold wrap-anywhere">{email}</strong>.
    </>
  ),
})

export const AuthForm = ({ next, authorizingAgent = false, invite }: AuthFormProps) => {
  const router = useRouter()
  const [email, setEmail] = useState(invite?.email ?? '')
  const [codeSent, setCodeSent] = useState(false)
  const [pending, setPending] = useState<Request | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [invalidInvite, setInvalidInvite] = useState(false)
  const [notice, setNotice] = useState('')
  const [otp, setOtp] = useState('')
  const controller = useMemo(() => createOTPInputController(), [])
  const cooldown = useCooldown(() => {
    setError((message) => (message === tooMany ? null : message))
  })
  const { seconds, requestsLimited, verifyingLimited } = cooldown
  const busy = Boolean(pending)
  const requestOptions = (request: Request) => ({
    ...(invite ? { body: { inviteToken: invite.token } } : {}),
    onError: ({ response }: { response: Response }) => {
      cooldown.limit(request, response)
    },
  })

  const showFailure = (failure: { code?: string; status: number; error?: unknown }) => {
    const code = failure.code ?? (typeof failure.error === 'string' ? failure.error : '')
    if (invite && code === INVITE_REQUIRED.code) {
      setInvalidInvite(true)
      return
    }
    if (failure.status === 429) {
      setError(tooMany)
      return
    }
    setError(errors[code] ?? 'Non è stato possibile continuare. Riprova tra poco.')
  }

  const requestCode = async () => {
    const address = normalizeEmail(email)
    const { error: failure } = await authClient.emailOtp.sendVerificationOtp({
      email: address,
      type: 'sign-in',
      fetchOptions: requestOptions('send'),
    })
    if (failure) {
      showFailure(failure)
      return
    }
    setEmail(address)
    setOtp('')
    setCodeSent(true)
    if (codeSent) {
      controller.focus()
    }
    setNotice(codeSent ? 'Nuovo codice richiesto. Usa solo il più recente.' : '')
    cooldown.start(SIGN_IN_CODE.resendInSeconds)
  }

  const sendCode = async () => {
    if (busy || requestsLimited) {
      return
    }
    setError(null)
    setNotice('')
    setPending('send')
    try {
      await requestCode()
    } catch {
      setError('Invio non riuscito. Controlla la connessione e riprova.')
    }
    setPending(null)
  }

  const submit = async () => {
    if (busy || verifyingLimited) {
      return
    }
    if (!codeSent) {
      await sendCode()
      return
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
      if ('redirect' in data && data.redirect === true && 'url' in data && typeof data.url === 'string') {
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

  return (
    <AuthCard {...(codeSent ? codeHeading(email, invite) : emailHeading(invite, authorizingAgent))}>
      <form
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
        className="flex flex-col gap-5"
      >
        {codeSent ? (
          <>
            <CodeField
              value={otp}
              controller={controller}
              busy={busy}
              invalid={Boolean(error)}
              onChange={(value) => {
                setOtp(value)
                setError(null)
              }}
              onChangeEmail={invite ? undefined : changeEmail}
            >
              <FormError message={error} />
              <CodeNotice text={notice} />
            </CodeField>
            <SubmitButton
              disabled={busy || verifyingLimited || otp.length !== SIGN_IN_CODE.length}
              pending={pending === 'verify'}
              pendingLabel="Verifica…"
              limited={verifyingLimited}
              seconds={seconds}
            >
              {invite || authorizingAgent ? 'Verifica e continua' : 'Accedi'}
            </SubmitButton>
          </>
        ) : (
          <>
            <EmailField
              label={invite ? 'Email dell’invito' : 'Email'}
              value={email}
              readOnly={Boolean(invite) || busy}
              onChange={(value) => {
                setEmail(value)
                setError(null)
              }}
            />
            <FormError message={error} />
            <SubmitButton
              disabled={busy || requestsLimited}
              pending={busy}
              pendingLabel="Invio…"
              limited={requestsLimited}
              seconds={seconds}
            >
              Invia il codice
            </SubmitButton>
          </>
        )}
      </form>
      {codeSent ? (
        <ResendCode
          busy={busy}
          sending={pending === 'send'}
          seconds={seconds}
          onResend={() => {
            void sendCode()
          }}
        />
      ) : (
        !invite && <FirstAccess />
      )}
    </AuthCard>
  )
}

interface SubmitButtonProps {
  disabled: boolean
  pending: boolean
  pendingLabel: string
  limited: boolean
  seconds: number
  children: ReactNode
}

const SubmitButton = ({ disabled, pending, pendingLabel, limited, seconds, children }: SubmitButtonProps) => {
  const label = limited && seconds > 0 ? `Riprova tra ${seconds} s` : children
  return (
    <button type="submit" disabled={disabled} className={PRIMARY_BUTTON}>
      {pending ? pendingLabel : label} <ArrowRight aria-hidden />
    </button>
  )
}

interface EmailFieldProps {
  label: string
  value: string
  readOnly: boolean
  onChange: (value: string) => void
}

const EmailField = ({ label, value, readOnly, onChange }: EmailFieldProps) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <FieldLabel htmlFor="email">{label}</FieldLabel>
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
      value={value}
      readOnly={readOnly}
      onChange={(event) => {
        onChange(event.currentTarget.value)
      }}
      className={FIELD_CLASS}
    />
  </div>
)

interface CodeFieldProps {
  value: string
  controller: ReturnType<typeof createOTPInputController>
  busy: boolean
  invalid: boolean
  onChange: (value: string) => void
  onChangeEmail?: () => void
  children: ReactNode
}

const CodeField = ({ value, controller, busy, invalid, onChange, onChangeEmail, children }: CodeFieldProps) => (
  <div className="flex min-w-0 flex-col gap-2.5">
    <div className="flex items-center justify-between gap-2">
      <FieldLabel htmlFor="otp">Codice a {SIGN_IN_CODE.length} cifre</FieldLabel>
      {onChangeEmail && (
        <button type="button" className={`${LINK_CLASS} text-sm`} disabled={busy} onClick={onChangeEmail}>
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
      value={value}
      onValueChange={onChange}
      readOnly={busy}
      aria-invalid={invalid}
      aria-describedby="otp-help"
      className="min-w-0"
    >
      <OTPInputGroup className="grid gap-1.5 sm:gap-2.5" style={{ gridTemplateColumns: `repeat(${SIGN_IN_CODE.length}, minmax(0, 1fr))` }}>
        {Array.from({ length: SIGN_IN_CODE.length }, (_, index) => (
          <OTPInputSlot
            key={index}
            index={index}
            className="border-input bg-card data-active:border-primary data-active:ring-primary/20 grid h-14 place-items-center rounded-lg border font-mono text-2xl font-medium shadow-xs data-active:ring-2"
          />
        ))}
      </OTPInputGroup>
    </OTPInput>
    {children}
  </div>
)

const CodeNotice = ({ text }: { text: string }) =>
  text && (
    <output className="text-primary flex items-center gap-2 text-sm">
      <MailCheck size={16} aria-hidden />
      {text}
    </output>
  )

interface ResendCodeProps {
  busy: boolean
  sending: boolean
  seconds: number
  onResend: () => void
}

const ResendCode = ({ busy, sending, seconds, onResend }: ResendCodeProps) => {
  const label = seconds ? `Invia di nuovo tra ${seconds} s` : 'Invia un nuovo codice'
  return (
    <div className="text-muted-foreground text-sm leading-relaxed">
      <p id="otp-help">Il codice vale {duration}.</p>
      <button
        type="button"
        className={`${LINK_CLASS} disabled:text-muted-foreground min-h-9`}
        disabled={busy || seconds > 0}
        onClick={onResend}
      >
        {sending ? 'Invio…' : label}
      </button>
    </div>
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
