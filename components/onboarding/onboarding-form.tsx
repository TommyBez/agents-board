'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight, Bot, CheckCircle2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useFormStatus } from 'react-dom'
import { z } from 'zod/mini'

import { FieldLabel, FormError, LINK_CLASS, NameFields, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { useSubmission } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { Avatar } from '@/components/ui/avatar'
import { normalizeHandle, PERSON_HANDLE_INPUT, PERSON_HANDLE_RULES, suggestedHandle } from '@/lib/accounts/handles'
import { fullName, splitFullName } from '@/lib/accounts/profile'
import { field } from '@/lib/form-data'
import { cn } from '@/lib/utils'

import { ContinueAuthorization } from './continue-authorization'

interface OnboardingFormProps {
  email: string
  shared: boolean
  save: FormAction
  suggestedName: string
  continueAuthorization: boolean
}

const handleCheck = z.object({ issue: z.nullable(z.string()) })

export const OnboardingForm = ({ email, save, suggestedName, continueAuthorization, shared }: OnboardingFormProps) => {
  const suggested = splitFullName(suggestedName)
  const [name, setName] = useState(fullName(suggested.firstName, suggested.lastName).trim())
  const [customHandle, setCustomHandle] = useState<string | null>(null)
  const handle = customHandle ?? suggestedHandle(name)
  const [checked, setChecked] = useState<{ handle: string; issue: string | null } | null>(null)
  const { form, pending, done, error, dismiss } = useSubmission(save)

  useEffect(() => {
    const controller = new AbortController()
    const verify = async () => {
      try {
        const response = await fetch(`/api/handles?handle=${encodeURIComponent(handle)}`, { signal: controller.signal })
        setChecked({ handle, ...handleCheck.parse(await response.json()) })
      } catch {
        if (!controller.signal.aborted) {
          setChecked({ handle, issue: 'Impossibile verificare ora la disponibilità.' })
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

  if (done) {
    return <ContinueAuthorization />
  }

  return (
    <form
      {...form}
      onChange={(event) => {
        const data = new FormData(event.currentTarget)
        setName(fullName(field(data, 'firstName'), field(data, 'lastName')).trim())
        dismiss()
      }}
      className="flex flex-col gap-5"
    >
      <div className="text-muted-foreground flex min-w-0 items-center gap-2 text-sm">
        <CheckCircle2 size={16} aria-hidden className="shrink-0 text-emerald-700" />
        <span className="wrap-anywhere">{email} · verificata</span>
      </div>
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">
          <NameFields firstName={suggested.firstName} lastName={suggested.lastName} />
        </div>
        <HandleField handle={handle} issue={checked?.handle === handle ? checked.issue : undefined} change={setCustomHandle} />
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
      <FormError message={error} />
      <SubmitButtons continueAuthorization={continueAuthorization} shared={shared} />
    </form>
  )
}

const HandleField = ({ handle, issue, change }: { handle: string; issue?: string | null; change: (handle: string) => void }) => (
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
        aria-invalid={issue === undefined ? undefined : issue !== null}
        className="h-11 min-w-0 flex-1 bg-transparent px-1 text-[15px] outline-none"
      />
      {issue === null && <CheckCircle2 className="mr-3 shrink-0 text-emerald-700" size={17} aria-hidden />}
    </div>
    <p id="handle-hint" className="subtle">
      Dopo il salvataggio non potrai cambiarlo.
    </p>
    <p id="handle-status" aria-live="polite" className={cn('text-destructive text-sm', typeof issue !== 'string' && 'sr-only')}>
      {issue === null ? `@${handle} è disponibile.` : issue}
    </p>
  </div>
)

const SubmitButtons = ({ continueAuthorization, shared }: Pick<OnboardingFormProps, 'continueAuthorization' | 'shared'>) => {
  const { pending, data } = useFormStatus()
  const entry = shared ? 'Entra nello spazio' : 'Entra in T-Board'
  const destination = continueAuthorization ? 'Continua all’autorizzazione' : entry
  const connecting = pending && data?.get('next') === 'agent'
  return (
    <div className="flex flex-col gap-2">
      <button type="submit" className={PRIMARY_BUTTON} disabled={pending}>
        {pending && !connecting ? 'Salvataggio…' : destination}
        <ArrowRight aria-hidden />
      </button>
      {!continueAuthorization && !shared && (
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
