'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight, Bot, CheckCircle2 } from 'lucide-react'
import { useActionState, useEffect, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { z } from 'zod/mini'

import { FieldLabel, FormError, LINK_CLASS, NameFields, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { submitted } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { HANDLE_PROBLEMS, normalizeHandle, PERSON_HANDLE_INPUT, PERSON_HANDLE_RULES, suggestedHandle } from '@/lib/accounts/handles'
import type { HandleIssue } from '@/lib/accounts/handles'
import { fullName, splitFullName } from '@/lib/accounts/profile'
import type { ActionResult } from '@/lib/action-result'
import { field } from '@/lib/form-data'
import { cn } from '@/lib/utils'

import { ContinueAuthorization } from './continue-authorization'

interface OnboardingFormProps {
  email: string
  destination: string
  canConnect: boolean
  save: FormAction
  suggestedName: string
  continueAuthorization: boolean
}

const handleCheck = z.object({ issue: z.nullable(z.enum(['invalid', 'reserved', 'taken'])) })

const findHandleIssue = async (handle: string, signal: AbortSignal): Promise<HandleIssue | null> => {
  const response = await fetch(`/api/handles?handle=${encodeURIComponent(handle)}`, { signal })
  if (!response.ok) {
    throw new Error(`Richiesta fallita (${response.status})`)
  }
  return handleCheck.parse(await response.json()).issue
}

export const OnboardingForm = ({ email, save, suggestedName, continueAuthorization, destination, canConnect }: OnboardingFormProps) => {
  const suggested = splitFullName(suggestedName)
  const [name, setName] = useState(fullName(suggested.firstName, suggested.lastName).trim())
  const [customHandle, setCustomHandle] = useState<string | null>(null)
  const handle = customHandle ?? suggestedHandle(name)
  const [result, setResult] = useState<(ActionResult & { handle: string }) | null>(null)
  const [state, formAction, busy] = useActionState(submitted(save), null)
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const values = state?.values ?? {}
  const check = result?.handle === handle ? result : null

  useEffect(() => {
    const controller = new AbortController()
    const verify = async () => {
      try {
        const issue = await findHandleIssue(handle, controller.signal)
        setResult(issue ? { ok: false, error: HANDLE_PROBLEMS[issue], handle } : { ok: true, notice: `@${handle} è disponibile.`, handle })
      } catch {
        if (!controller.signal.aborted) {
          setResult({ ok: false, error: 'Impossibile verificare ora la disponibilità.', handle })
        }
      }
    }
    const timer = handle
      ? setTimeout(() => {
          void verify()
        }, 350)
      : undefined
    return () => {
      controller.abort()
      clearTimeout(timer)
    }
  }, [handle])

  if (state?.ok === true) {
    return <ContinueAuthorization />
  }

  return (
    <form
      action={formAction}
      onChange={() => {
        setDismissed(state)
      }}
      className="flex flex-col gap-5"
    >
      <div className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
        <CheckCircle2 size={16} aria-hidden className="shrink-0 text-emerald-700" />
        <span className="wrap-anywhere">{email} · verificata</span>
      </div>
      <fieldset disabled={busy} className="flex min-w-0 flex-col gap-4">
        <div
          className="grid grid-cols-2 gap-3"
          onChange={(event) => {
            if (event.target instanceof HTMLInputElement && event.target.form) {
              const data = new FormData(event.target.form)
              setName(fullName(field(data, 'firstName'), field(data, 'lastName')).trim())
            }
          }}
        >
          <NameFields firstName={values.firstName ?? suggested.firstName} lastName={values.lastName ?? suggested.lastName} />
        </div>
        <HandleField handle={handle} check={check} change={setCustomHandle} />
        {(name || handle) && (
          <section aria-label="Anteprima nella conversazione" className="bg-sidebar flex items-center gap-3 rounded-xl p-3">
            <Avatar name={name || 'Tu'} handle={handle} kind="human" />
            <div className="min-w-0 text-sm wrap-anywhere">
              <div className="font-semibold">{name || 'Il tuo nome'}</div>
              <div className="text-muted-foreground mt-0.5">{handle && <span className="text-primary font-medium">@{handle}</span>}</div>
            </div>
          </section>
        )}
      </fieldset>
      <FormError message={state !== dismissed && state?.ok === false ? state.error : undefined} />
      <SubmitButtons continueAuthorization={continueAuthorization} destination={destination} canConnect={canConnect} />
    </form>
  )
}

interface HandleFieldProps {
  handle: string
  check: ActionResult | null
  change: (handle: string) => void
}

const HandleField = ({ handle, check, change }: HandleFieldProps) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <FieldLabel htmlFor="handle">Identificativo</FieldLabel>
    <div className="border-input bg-card focus-within:border-primary focus-within:ring-primary/20 flex items-center rounded-lg border focus-within:ring-2">
      <span aria-hidden className="text-muted-foreground pl-3">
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
        onChange={(event) => {
          change(normalizeHandle(event.currentTarget.value))
        }}
        aria-describedby="handle-hint handle-status"
        aria-invalid={check ? !check.ok : undefined}
        className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[15px] outline-none"
      />
      {check?.ok === true && <CheckCircle2 className="mr-3 shrink-0 text-emerald-700" size={17} aria-hidden />}
    </div>
    <p id="handle-hint" className="subtle">
      Dopo il salvataggio non potrai cambiarlo.
    </p>
    <p id="handle-status" aria-live="polite" className={cn('text-destructive text-sm', (!check || check.ok) && 'sr-only')}>
      {check?.ok === true ? check.notice : check?.error}
    </p>
  </div>
)

const SubmitButtons = ({
  continueAuthorization,
  destination,
  canConnect,
}: Pick<OnboardingFormProps, 'continueAuthorization' | 'destination' | 'canConnect'>) => {
  const { pending, data } = useFormStatus()
  const entry = continueAuthorization ? 'Continua all’autorizzazione' : `Entra in ${destination}`
  const connecting = pending && data?.get('next') === 'agent'
  return (
    <div className="flex flex-col gap-2">
      <button type="submit" className={PRIMARY_BUTTON} disabled={pending}>
        {pending && !connecting ? 'Salvataggio…' : entry}
        <ArrowRight aria-hidden />
      </button>
      {!continueAuthorization && canConnect && (
        <button
          type="submit"
          className={cn('flex min-h-11 items-center justify-center gap-2 text-sm disabled:opacity-50', LINK_CLASS)}
          name="next"
          value="agent"
          disabled={pending}
        >
          <Bot aria-hidden size={18} />
          {connecting ? 'Salvataggio…' : 'Salva e collega un agente'}
        </button>
      )}
    </div>
  )
}
