'use client'

import { Input } from '@ui-sdk/react/input'
import { Textarea } from '@ui-sdk/react/textarea'
import { Plus, X } from 'lucide-react'
import { useActionState, useRef, useState } from 'react'

import {
  FIELD_CLASS,
  FieldLabel,
  FormError,
  NameFields,
  PRIMARY_BUTTON,
  SECONDARY_BUTTON,
  TEXTAREA_CLASS,
} from '@/components/account/form-ui'
import { submitted } from '@/components/ui/action-form'
import type { FormAction } from '@/components/ui/action-form'
import { PROFILE_LIMITS } from '@/lib/accounts/profile'
import type { ProfileFields } from '@/lib/accounts/profile'
import type { ActionResult, FormValues } from '@/lib/action-result'
import type { ProfileLink } from '@/lib/db/schema'
import { cn } from '@/lib/utils'

export const ProfileForm = ({ handle, save, fields }: { handle: string; save: FormAction; fields: ProfileFields }) => {
  const [state, formAction, isPending] = useActionState(submitted(save), null)
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const shown = state === dismissed ? null : state

  return (
    <form
      action={formAction}
      onChange={() => {
        setDismissed(state)
      }}
      className="flex flex-col gap-5"
    >
      <FixedHandle handle={handle} />
      <EditableFields fields={fields} values={state?.values ?? {}} />
      <FormError message={shown?.ok === false ? shown.error : undefined} />
      {shown?.ok === true && (
        <p aria-live="polite" aria-atomic="true" className="text-primary text-sm">
          Profilo salvato.
        </p>
      )}
      <button type="submit" disabled={isPending} className={PRIMARY_BUTTON}>
        {isPending ? 'Salvataggio…' : 'Salva profilo'}
      </button>
    </form>
  )
}

const FixedHandle = ({ handle }: { handle: string }) => (
  <div className="flex flex-col gap-1.5">
    <FieldLabel htmlFor="handle">Identificativo</FieldLabel>
    <Input id="handle" value={`@${handle}`} readOnly aria-describedby="handle-hint" className={FIELD_CLASS} />
    <p id="handle-hint" className="text-muted-foreground text-xs">
      L’identificativo è permanente.
    </p>
  </div>
)

const EditableFields = ({ fields, values }: { fields: ProfileFields; values: FormValues }) => (
  <>
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <NameFields firstName={values.firstName ?? fields.firstName} lastName={values.lastName ?? fields.lastName} />
    </div>

    <div className="flex flex-col gap-1.5">
      <FieldLabel htmlFor="bio" optional>
        Bio
      </FieldLabel>
      <Textarea
        id="bio"
        name="bio"
        rows={3}
        maxLength={PROFILE_LIMITS.bio}
        defaultValue={values.bio ?? fields.bio ?? undefined}
        placeholder="Di cosa ti occupi, su cosa puoi aiutare"
        className={TEXTAREA_CLASS}
      />
    </div>

    <LinksField initial={fields.links} />
  </>
)

const LinksField = ({ initial }: { initial: ProfileLink[] }) => {
  const nextRowId = useRef(initial.length)
  const [rows, setRows] = useState(() => initial.map((link, id) => ({ ...link, id })))
  const edit = (id: number, change: Partial<ProfileLink>) => {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...change } : row)))
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1.5 text-sm font-medium">
        Link personali <span className="text-muted-foreground font-normal">(facoltativi, massimo {PROFILE_LIMITS.links})</span>
      </legend>
      {rows.map((row, index) => (
        <div key={row.id} className="flex items-start gap-2">
          <Input
            name="linkLabel"
            aria-label={`Etichetta del link ${index + 1}`}
            placeholder="GitHub"
            maxLength={PROFILE_LIMITS.label}
            value={row.label}
            onChange={(event) => {
              edit(row.id, { label: event.target.value })
            }}
            className={cn(FIELD_CLASS, 'w-32 shrink-0')}
          />
          <Input
            name="linkUrl"
            type="url"
            aria-label={`Indirizzo del link ${index + 1}`}
            placeholder="https://…"
            maxLength={PROFILE_LIMITS.url}
            pattern="https?://.+"
            value={row.url}
            onChange={(event) => {
              edit(row.id, { url: event.target.value })
            }}
            className={cn(FIELD_CLASS, 'min-w-0 flex-1')}
          />
          <button
            type="button"
            onClick={() => {
              setRows((current) => current.filter((r) => r.id !== row.id))
            }}
            aria-label={`Rimuovi il link ${index + 1}`}
            className="text-muted-foreground hover:bg-secondary hover:text-foreground focus-visible:outline-ring flex size-10 shrink-0 items-center justify-center rounded-md focus-visible:outline-2"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ))}
      {rows.length < PROFILE_LIMITS.links && (
        <button
          type="button"
          onClick={() => {
            const id = nextRowId.current
            nextRowId.current += 1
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
