'use client'

import { Input } from '@ui-sdk/react/input'
import { ArrowRight } from 'lucide-react'
import { unstable_rethrow } from 'next/navigation'
import { startTransition, useActionState } from 'react'

import { FIELD_CLASS, PRIMARY_BUTTON } from '@/components/account/form-ui'
import { ActionForm } from '@/components/ui/action-form'
import { ErrorNote } from '@/components/ui/error-note'
import { focusOnMount } from '@/components/ui/focus'
import { formValues } from '@/lib/action-result'
import type { FormValues } from '@/lib/action-result'
import { createActiveSpace, openSpaceDraft } from '@/lib/spaces/actions'
import type { SpaceCreationResult } from '@/lib/spaces/actions'
import { MAX_SPACE_NAME, MAX_SPACE_PURPOSE } from '@/lib/spaces/limits'
import type { SpaceOption } from '@/lib/spaces/model'

const CONNECTION_LOST = 'Connessione interrotta. Verifica gli aggiornamenti prima di riprovare.'

const SpaceFields = ({ focused, values }: { focused: boolean; values: FormValues }) => (
  <>
    <label className="label">
      Nome del cliente
      <Input
        className={FIELD_CLASS}
        name="name"
        required
        ref={focused ? focusOnMount : undefined}
        maxLength={MAX_SPACE_NAME}
        defaultValue={values.name}
      />
    </label>
    <label className="label">
      Su cosa lavorerete?
      <textarea className="field" rows={3} name="purpose" required maxLength={MAX_SPACE_PURPOSE} defaultValue={values.purpose} />
    </label>
  </>
)

export const SpaceDraftForm = ({ focused }: { focused: boolean }) => (
  <ActionForm action={openSpaceDraft} className="flex flex-col gap-4">
    {(values) => (
      <>
        <SpaceFields focused={focused} values={values} />
        <button type="submit" className={PRIMARY_BUTTON}>
          Crea spazio <ArrowRight />
        </button>
        <button type="submit" className="button" name="draft" value="1">
          Salva bozza
        </button>
      </>
    )}
  </ActionForm>
)

interface InlineSpaceFormProps {
  onCreated: (space: SpaceOption) => void
  onCancel: () => void
}

export const InlineSpaceForm = ({ onCreated, onCancel }: InlineSpaceFormProps) => {
  const [state, formAction, pending] = useActionState(
    async (_: SpaceCreationResult | null, form: FormData): Promise<SpaceCreationResult> => {
      try {
        const result = await createActiveSpace(form)
        if (result.ok) {
          startTransition(() => {
            onCreated(result.space)
          })
        }
        return result.ok ? result : { ...result, values: formValues(form) }
      } catch (error) {
        unstable_rethrow(error)
        return { ok: false, error: CONNECTION_LOST, values: formValues(form) }
      }
    },
    null
  )
  return (
    <form action={formAction} className="bg-sidebar border-border space-y-3 rounded-xl border p-4" aria-busy={pending}>
      <p className="text-sm font-semibold">Nuovo spazio</p>
      <fieldset disabled={pending} className="flex min-w-0 flex-col gap-3 disabled:opacity-70">
        <SpaceFields focused values={state?.ok === false ? (state.values ?? {}) : {}} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className="button primary">
            {pending ? 'Creazione…' : 'Crea spazio'}
          </button>
          <button type="button" className="button" onClick={onCancel}>
            Annulla
          </button>
        </div>
      </fieldset>
      <ErrorNote error={state?.ok === false ? state.error : null} />
    </form>
  )
}
