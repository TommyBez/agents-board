'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Plus, X } from 'lucide-react'
import { checkHandle, completeOnboarding, updateProfile, type HandleCheck } from '@/app/account-actions'
import type { ProfileLink } from '@/lib/db/schema'
import { cn } from '@/lib/utils'
import { useFormAction } from './use-form-action'
import { FIELD_CLASS, FieldLabel, FormError, PRIMARY_BUTTON, SECONDARY_BUTTON, TEXTAREA_CLASS } from './form-ui'

const MAX_LINKS = 5

interface ProfileFormProps {
  mode: 'onboarding' | 'profile'
  /** The existing handle, if any: it is the Board identity and cannot change. */
  handle: string | null
  defaults: { firstName: string; lastName: string; bio: string; links: ProfileLink[] }
}

export function ProfileForm({ mode, handle, defaults }: ProfileFormProps) {
  const router = useRouter()
  const [state, onSubmit, isPending] = useFormAction(mode === 'onboarding' ? completeOnboarding : updateProfile)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!state?.ok) return
    if (mode === 'onboarding') {
      router.replace('/c/generale')
    } else {
      setSaved(true)
      router.refresh()
    }
  }, [state, mode, router])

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
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="firstName">Nome</FieldLabel>
          <Input id="firstName" name="firstName" required maxLength={60} autoComplete="given-name" defaultValue={defaults.firstName} className={FIELD_CLASS} />
        </div>
        <div className="flex flex-col gap-1.5">
          <FieldLabel htmlFor="lastName">Cognome</FieldLabel>
          <Input id="lastName" name="lastName" required maxLength={60} autoComplete="family-name" defaultValue={defaults.lastName} className={FIELD_CLASS} />
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <FieldLabel htmlFor="bio" optional>
          Bio
        </FieldLabel>
        <Textarea id="bio" name="bio" rows={3} maxLength={500} defaultValue={defaults.bio} placeholder="Di cosa ti occupi, su cosa puoi aiutare" className={TEXTAREA_CLASS} />
      </div>

      <LinksField initial={defaults.links} />

      <FormError message={state?.error} />
      {saved && (
        <p role="status" className="text-sm text-primary">
          Profilo salvato.
        </p>
      )}
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Salvataggio…' : mode === 'onboarding' ? 'Entra nella bacheca' : 'Salva profilo'}
      </button>
    </form>
  )
}

function HandleField() {
  const [value, setValue] = useState('')
  const [check, setCheck] = useState<(HandleCheck & { for: string }) | null>(null)
  const latest = useRef('')

  useEffect(() => {
    const handle = value.trim().toLowerCase()
    latest.current = handle
    if (!handle) {
      setCheck(null)
      return
    }
    const timer = setTimeout(async () => {
      const result = await checkHandle(handle)
      if (latest.current === handle) setCheck({ ...result, for: handle })
    }, 350)
    return () => clearTimeout(timer)
  }, [value])

  const current = check && check.for === value.trim().toLowerCase() ? check : null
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
          minLength={2}
          maxLength={24}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="giulia"
          value={value}
          onChange={(event) => setValue(event.currentTarget.value.toLowerCase())}
          aria-describedby="handle-status handle-hint"
          aria-invalid={current ? !current.available : undefined}
          className="h-10 min-w-0 flex-1 bg-transparent px-1 text-sm outline-none"
        />
      </div>
      <p id="handle-status" aria-live="polite" className={cn('text-xs', current ? (current.available ? 'text-primary' : 'text-destructive') : 'sr-only')}>
        {current?.message ?? ''}
      </p>
      <p id="handle-hint" className="text-xs text-muted-foreground">
        Con l’handle persone e agenti ti menzionano. Lettere minuscole, numeri e trattini; non potrai cambiarlo.
      </p>
    </div>
  )
}

let nextRowId = 0

function LinksField({ initial }: { initial: ProfileLink[] }) {
  const [rows, setRows] = useState(() => initial.map((link) => ({ ...link, id: nextRowId++ })))

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">
        Link personali <span className="font-normal text-muted-foreground">(facoltativi, massimo {MAX_LINKS})</span>
      </legend>
      {rows.map((row, index) => (
        <div key={row.id} className="flex items-start gap-2">
          <Input
            name="linkLabel"
            aria-label={`Etichetta del link ${index + 1}`}
            placeholder="GitHub"
            maxLength={40}
            defaultValue={row.label}
            className={cn(FIELD_CLASS, 'w-32 shrink-0')}
          />
          <Input
            name="linkUrl"
            type="url"
            aria-label={`Indirizzo del link ${index + 1}`}
            placeholder="https://…"
            maxLength={300}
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
      {rows.length < MAX_LINKS && (
        <button
          type="button"
          onClick={() => setRows((current) => [...current, { label: '', url: '', id: nextRowId++ }])}
          className={cn(SECONDARY_BUTTON, 'self-start')}
        >
          <Plus className="size-3.5" aria-hidden />
          Aggiungi un link
        </button>
      )}
    </fieldset>
  )
}
