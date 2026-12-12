'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Plus, X } from 'lucide-react'
import type { AccountResult } from '@/lib/accounts/forms'
import { PERSON_HANDLE_INPUT, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { PROFILE_LIMITS } from '@/lib/accounts/profile'
import type { ProfileDefaults } from '@/lib/accounts/profiles'
import { HOME_PATH } from '@/lib/channels/routes'
import type { ProfileLink } from '@/lib/db/schema'
import { cn } from '@/lib/utils'
import { useFormAction } from '@/components/account/use-form-action'
import { FIELD_CLASS, FieldLabel, FormError, NameFields, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA_CLASS } from '@/components/account/form-ui'
import { CONTINUE_FAILED, continueAuthorization } from './continue-authorization'

type SaveProfile = (formData: FormData) => Promise<AccountResult>
type CheckHandle = (raw: string) => Promise<{ available: boolean; message: string }>

interface OnboardingFormProps {
  handle: string | null
  checkHandle: CheckHandle
  save: SaveProfile
  defaults: ProfileDefaults
  continueAuthorization: boolean
}

export function OnboardingForm({ handle, checkHandle, save, defaults, continueAuthorization: resume }: OnboardingFormProps) {
  const router = useRouter()
  const [state, onSubmit, isPending] = useFormAction(save)
  const [resuming, setResuming] = useState<'idle' | 'running' | 'failed'>('idle')

  useEffect(() => {
    if (!state?.ok) return
    if (!resume) {
      router.replace(HOME_PATH)
      return
    }
    // The auth client navigates to the next step itself; only a failure stays on this page.
    setResuming('running')
    continueAuthorization().then((ok) => {
      if (!ok) setResuming('failed')
    })
  }, [state, router, resume])

  const busy = isPending || resuming === 'running'
  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      {handle ? <FixedHandle handle={handle} /> : <HandleField check={checkHandle} />}
      <ProfileFields defaults={defaults} />
      <FormError message={state?.error ?? (resuming === 'failed' ? CONTINUE_FAILED : null)} />
      {resuming === 'failed' ? (
        <button type="button" onClick={() => router.replace(HOME_PATH)} className={PRIMARY_BUTTON}>
          Vai alla bacheca
        </button>
      ) : (
        <button type="submit" disabled={busy} className={PRIMARY_BUTTON}>
          {busy ? 'Salvataggio…' : resume ? 'Salva e continua' : 'Entra nella bacheca'}
        </button>
      )}
    </form>
  )
}

export function ProfileForm({ handle, save, defaults }: { handle: string; save: SaveProfile; defaults: ProfileDefaults }) {
  const router = useRouter()
  const [state, onSubmit, isPending] = useFormAction(save)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!state?.ok) return
    setSaved(true)
    router.refresh()
  }, [state, router])

  return (
    <form onSubmit={onSubmit} onChange={() => setSaved(false)} className="flex flex-col gap-5">
      <FixedHandle handle={handle} />
      <ProfileFields defaults={defaults} />
      <FormError message={state?.error} />
      {saved && (
        <p role="status" className="text-sm text-primary">
          Profilo salvato.
        </p>
      )}
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Salvataggio…' : 'Salva profilo'}
      </button>
    </form>
  )
}

function FixedHandle({ handle }: { handle: string }) {
  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="handle">Handle</FieldLabel>
      <Input id="handle" value={`@${handle}`} readOnly aria-describedby="handle-hint" className={FIELD_CLASS} />
      <p id="handle-hint" className="text-xs text-muted-foreground">
        Handle permanente
      </p>
    </div>
  )
}

function ProfileFields({ defaults }: { defaults: ProfileDefaults }) {
  return (
    <>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <NameFields firstName={defaults.firstName} lastName={defaults.lastName} />
      </div>

      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="bio" optional>
          Bio
        </FieldLabel>
        <Textarea id="bio" name="bio" rows={3} maxLength={PROFILE_LIMITS.bio} defaultValue={defaults.bio} placeholder="Di cosa ti occupi, su cosa puoi aiutare" className={TEXTAREA_CLASS} />
      </div>

      <LinksField initial={defaults.links} />
    </>
  )
}

function HandleField({ check: checkHandle }: { check: CheckHandle }) {
  const [value, setValue] = useState('')
  const [result, setResult] = useState<(Awaited<ReturnType<CheckHandle>> & { value: string }) | null>(null)
  const check = result?.value === value ? result : null

  useEffect(() => {
    if (!value) return
    let canceled = false
    const timer = setTimeout(async () => {
      const response = await checkHandle(value)
      if (!canceled) setResult({ ...response, value })
    }, 350)
    return () => {
      canceled = true
      clearTimeout(timer)
    }
  }, [value, checkHandle])

  return (
    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="handle">Handle</FieldLabel>
      <div className="flex items-center rounded-md border border-input bg-card focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
        <span aria-hidden className="pl-3 text-sm text-muted-foreground">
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
          placeholder="giulia"
          value={value}
          onChange={(event) => setValue(event.currentTarget.value.toLowerCase())}
          aria-describedby="handle-status handle-hint"
          aria-invalid={check ? !check.available : undefined}
          className="h-10 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none"
        />
      </div>
      <p id="handle-status" aria-live="polite" className={cn('text-xs', check ? (check.available ? 'text-primary' : 'text-destructive') : 'sr-only')}>
        {check?.message ?? ''}
      </p>
      <p id="handle-hint" className="text-xs text-muted-foreground">
        Permanente · lettere minuscole, numeri e trattini.
      </p>
    </div>
  )
}

function LinksField({ initial }: { initial: ProfileLink[] }) {
  const nextRowId = useRef(initial.length)
  const [rows, setRows] = useState(() => initial.map((link, id) => ({ ...link, id })))

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">
        Link personali <span className="font-normal text-muted-foreground">(facoltativi, massimo {PROFILE_LIMITS.links})</span>
      </legend>
      {rows.map((row, index) => (
        <div key={row.id} className="flex items-start gap-2">
          <Input
            name="linkLabel"
            aria-label={`Etichetta del link ${index + 1}`}
            placeholder="GitHub"
            maxLength={PROFILE_LIMITS.label}
            defaultValue={row.label}
            className={cn(FIELD_CLASS, 'w-32 shrink-0')}
          />
          <Input
            name="linkUrl"
            type="url"
            aria-label={`Indirizzo del link ${index + 1}`}
            placeholder="https://…"
            maxLength={PROFILE_LIMITS.url}
            pattern="https?://.+"
            defaultValue={row.url}
            className={cn(FIELD_CLASS, 'min-w-0 flex-1')}
          />
          <button
            type="button"
            onClick={() => setRows((current) => current.filter((r) => r.id !== row.id))}
            aria-label={`Rimuovi il link ${index + 1}`}
            className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      {rows.length < PROFILE_LIMITS.links && (
        <button
          type="button"
          onClick={() => {
            const id = nextRowId.current++
            setRows((current) => [...current, { label: '', url: '', id }])
          }}
          className={cn(SECONDARY_BUTTON, 'self-start')}
        >
          <Plus className="size-3.5" aria-hidden />
          Aggiungi un link
        </button>
      )}
    </fieldset>
  )
}
