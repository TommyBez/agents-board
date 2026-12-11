'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Plus, X } from 'lucide-react'
import { checkHandle, saveProfile } from '@/app/profile/actions'
import type { profileDefaults } from '@/app/profile/data'
import { PROFILE_LIMITS } from '@/lib/accounts/forms'
import { PERSON_HANDLE_INPUT, PERSON_HANDLE_RULES } from '@/lib/accounts/handles'
import { HOME_PATH } from '@/lib/channels/policy'
import type { ProfileLink } from '@/lib/db/schema'
import { cn } from '@/lib/utils'
import { useFormAction } from './use-form-action'
import { CONTINUE_FAILED, continueAuthorization } from './continue-authorization'
import { FIELD_CLASS, FieldLabel, FormError, NameFields, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA_CLASS } from './form-ui'

interface ProfileFormProps {
  mode: 'onboarding' | 'profile'
  handle: string | null
  defaults: Awaited<ReturnType<typeof profileDefaults>>
  continueAuthorization?: boolean
}

export function ProfileForm({ mode, handle, defaults, continueAuthorization: resume = false }: ProfileFormProps) {
  const router = useRouter()
  const [state, onSubmit, isPending] = useFormAction(saveProfile.bind(null, mode))
  const [saved, setSaved] = useState(false)
  const [resuming, setResuming] = useState<'idle' | 'running' | 'failed'>('idle')

  useEffect(() => {
    if (!state?.ok) return
    if (mode === 'onboarding') {
      if (!resume) {
        router.replace(HOME_PATH)
        return
      }
      // The auth client navigates to the next step itself; only a failure stays on this page.
      setResuming('running')
      continueAuthorization().then((ok) => {
        if (!ok) setResuming('failed')
      })
    } else {
      setSaved(true)
      router.refresh()
    }
  }, [state, mode, router, resume])

  return (
    <form onSubmit={onSubmit} onChange={() => setSaved(false)} className="flex flex-col gap-5">
      {handle ? (
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="handle">Handle</FieldLabel>
          <Input id="handle" value={`@${handle}`} readOnly aria-describedby="handle-hint" className={FIELD_CLASS} />
          <p id="handle-hint" className="text-xs text-muted-foreground">
            È la tua identità nei canali e non si può cambiare.
          </p>
        </div>
      ) : (
        <HandleField />
      )}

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

      <FormError message={state?.error ?? (resuming === 'failed' ? CONTINUE_FAILED : null)} />
      {saved && (
        <p role="status" className="text-sm text-primary">
          Profilo salvato.
        </p>
      )}
      {resuming === 'failed' ? (
        <button type="button" onClick={() => router.replace(HOME_PATH)} className={PRIMARY_BUTTON}>
          Vai alla bacheca
        </button>
      ) : (
        <button type="submit" disabled={isPending || resuming === 'running'} className={PRIMARY_BUTTON}>
          {isPending || resuming === 'running' ? 'Salvataggio…' : mode === 'onboarding' ? (resume ? 'Salva e continua' : 'Entra nella bacheca') : 'Salva profilo'}
        </button>
      )}
    </form>
  )
}

function HandleField() {
  const [value, setValue] = useState('')
  const [result, setResult] = useState<(Awaited<ReturnType<typeof checkHandle>> & { value: string }) | null>(null)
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
  }, [value])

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
        Con l’handle persone e agenti ti menzionano. Lettere minuscole, numeri e trattini, senza trattino finale; non potrai cambiarlo.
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
