'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { ArrowRight, Bot, CheckCircle2 } from 'lucide-react'
import { AuthorAvatar } from '@/components/t-board/author'
import { FieldLabel, FormError, LINK_CLASS, NameFields, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ACCOUNT_PATHS } from '@/lib/accounts/routes'
import { GENERIC_ERROR, type AccountResult } from '@/lib/accounts/forms'
import { normalizeHandle, PERSON_HANDLE_INPUT, PERSON_HANDLE_RULES, suggestedHandle } from '@/lib/accounts/handles'
import { fullName } from '@/lib/accounts/profile'
import type { ProfileDefaults } from '@/lib/accounts/profiles'
import { cn } from '@/lib/utils'
import { ContinueAuthorization } from './continue-authorization'

type CheckHandle = (raw: string) => Promise<{ available: boolean; message: string }>

interface OnboardingFormProps {
  email: string
  destination?: string
  shared: boolean
  checkHandle: CheckHandle
  save: (formData: FormData) => Promise<AccountResult>
  defaults: ProfileDefaults
  continueAuthorization: boolean
}

export function OnboardingForm({ email, checkHandle, save, defaults, continueAuthorization, destination, shared }: OnboardingFormProps) {
  const router = useRouter()
  const [name, setName] = useState(fullName(defaults.firstName, defaults.lastName).trim())
  const [customHandle, setCustomHandle] = useState<string | null>(null)
  const handle = customHandle ?? suggestedHandle(name)
  const [result, setResult] = useState<(Awaited<ReturnType<CheckHandle>> & { handle: string }) | null>(null)
  const [error, setError] = useState('')
  const [phase, setPhase] = useState<'editing' | 'saving' | 'connecting' | 'resuming'>('editing')
  const check = result?.handle === handle ? result : null
  const busy = phase !== 'editing'

  useEffect(() => {
    if (!handle) return
    let canceled = false
    const timer = setTimeout(async () => {
      const response = await checkHandle(handle).catch(() => null)
      if (!canceled && response) setResult({ ...response, handle })
    }, 350)
    return () => {
      canceled = true
      clearTimeout(timer)
    }
  }, [handle, checkHandle])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const data = new FormData(form, (event.nativeEvent as SubmitEvent).submitter)
    const connect = data.get('next') === 'agent'
    setError('')
    setPhase(connect ? 'connecting' : 'saving')
    const result = await save(data).catch(() => ({ ok: false as const, error: GENERIC_ERROR }))
    if (!result.ok) {
      setPhase('editing')
      setError(result.error)
    } else if (continueAuthorization) setPhase('resuming')
    else router.replace(connect ? ACCOUNT_PATHS.agents : (destination ?? '/'))
  }

  if (phase === 'resuming') return <ContinueAuthorization />

  return (
    <form onSubmit={submit} onChange={() => setError('')} className="flex flex-col gap-5">
      <div className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
        <CheckCircle2 size={16} aria-hidden className="shrink-0 text-emerald-700" />
        <span className="wrap-anywhere">{email} · verificata</span>
      </div>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        <div
          className="grid grid-cols-2 gap-3"
          onChange={(event) => {
            const form = (event.target as HTMLInputElement).form
            if (!form) return
            const data = new FormData(form)
            setName(fullName(String(data.get('firstName')), String(data.get('lastName'))).trim())
          }}
        >
          <NameFields firstName={defaults.firstName} lastName={defaults.lastName} />
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <FieldLabel htmlFor="handle">Identificativo</FieldLabel>
          <div className="flex items-center rounded-lg border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
            <span aria-hidden className="pl-3 text-muted-foreground">
              @
            </span>
            <Input
              id="handle"
              name="handle"
              required
              {...PERSON_HANDLE_INPUT}
              title={PERSON_HANDLE_RULES}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="giulia-mori"
              value={handle}
              onChange={(event) => setCustomHandle(normalizeHandle(event.currentTarget.value))}
              aria-describedby="handle-hint handle-status"
              aria-invalid={check ? !check.available : undefined}
              className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[15px] outline-none"
            />
            {check?.available && <CheckCircle2 className="mr-3 shrink-0 text-emerald-700" size={17} aria-hidden />}
          </div>
          <p id="handle-hint" className="subtle">
            Dopo il salvataggio non potrai cambiarlo.
          </p>
          <p id="handle-status" aria-live="polite" className={cn('text-sm text-destructive', (!check || check.available) && 'sr-only')}>
            {check?.message}
          </p>
        </div>
        {(name || handle) && (
          <section aria-label="Anteprima nella conversazione" className="flex items-center gap-3 rounded-xl bg-sidebar p-3">
            <AuthorAvatar name={name || 'Tu'} handle={handle} kind="human" />
            <div className="min-w-0 text-sm wrap-anywhere">
              <div className="font-semibold">{name || 'Il tuo nome'}</div>
              <div className="mt-0.5 text-muted-foreground">{handle && <span className="font-medium text-primary">@{handle}</span>}</div>
            </div>
          </section>
        )}
      </fieldset>
      <FormError message={error} />
      <div className="flex flex-col gap-2">
        <button type="submit" className={PRIMARY_BUTTON} disabled={busy}>
          {phase === 'saving'
            ? 'Salvataggio…'
            : continueAuthorization
              ? 'Continua all’autorizzazione'
              : shared
                ? 'Entra nello spazio'
                : 'Entra in T-Board'}
          <ArrowRight aria-hidden />
        </button>
        {!continueAuthorization && !shared && (
          <button
            type="submit"
            className={cn('flex min-h-11 items-center justify-center gap-2 text-sm disabled:opacity-50', LINK_CLASS)}
            name="next"
            value="agent"
            disabled={busy}
          >
            <Bot aria-hidden size={18} />
            {phase === 'connecting' ? 'Salvataggio…' : 'Salva e collega un agente'}
          </button>
        )}
      </div>
    </form>
  )
}
