'use client'

import { toast } from '@ui-sdk/react/toast'
import { Check, LoaderCircle } from 'lucide-react'
import { unstable_rethrow } from 'next/navigation'
import { startTransition, useActionState, useId, useState } from 'react'
import type { ReactNode, SubmitEvent } from 'react'

import { formValues } from '@/lib/action-result'
import type { ActionResult, FormValues } from '@/lib/action-result'
import { cn } from '@/lib/utils'

import { ErrorNote } from './error-note'

export type ActionDone = Extract<ActionResult, { ok: true }>
export type FormAction = (form: FormData) => Promise<ActionResult>

const CONNECTION_LOST = 'Connessione interrotta. Verifica gli aggiornamenti prima di riprovare.'

export const attempt = async (call: () => Promise<ActionResult>, form?: FormData): Promise<ActionResult> => {
  try {
    return await call()
  } catch (error) {
    unstable_rethrow(error)
    return { ok: false, error: CONNECTION_LOST, values: form && formValues(form) }
  }
}

export const submitted =
  (action: FormAction, onSuccess?: (result: ActionDone) => void) =>
  async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
    const result = await attempt(async () => await action(form), form)
    if (!result.ok) {
      return result
    }
    if (result.warning !== undefined) {
      toast(result.warning)
    }
    if (onSuccess) {
      startTransition(() => {
        onSuccess(result)
      })
    }
    return result
  }

interface ActionFormProps {
  id?: string
  action: FormAction
  onSuccess?: (result: ActionDone) => void
  confirm?: string
  effects?: string[]
  acknowledge?: boolean
  className?: string
  children: ReactNode | ((values: FormValues) => ReactNode)
}

export const ActionForm = ({ id, action, onSuccess, confirm, effects, acknowledge = true, className, children }: ActionFormProps) => {
  const [asking, setAsking] = useState(false)
  const [state, formAction, pending] = useActionState(
    submitted(action, (result) => {
      setAsking(false)
      onSuccess?.(result)
    }),
    null
  )
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const shown = state === dismissed ? null : state
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    if (confirm === undefined || asking) {
      return
    }
    event.preventDefault()
    setAsking(true)
  }
  return (
    <form
      id={id}
      action={formAction}
      onSubmit={submit}
      onChange={() => {
        setDismissed(state)
      }}
      className="min-w-0 space-y-2"
      aria-busy={pending}
    >
      <fieldset disabled={pending} className={cn('min-w-0 disabled:opacity-70', className)}>
        {typeof children === 'function' ? children(state?.values ?? {}) : children}
        {asking && confirm !== undefined && (
          <Confirmation
            text={confirm}
            effects={effects}
            acknowledge={acknowledge}
            back={() => {
              setAsking(false)
            }}
          />
        )}
      </fieldset>
      {pending && (
        <span aria-live="polite" aria-atomic="true" className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
          <LoaderCircle aria-hidden size={14} className="animate-spin" />
          Un momento…
        </span>
      )}
      {shown?.ok === true && shown.notice !== undefined && !pending && (
        <p aria-live="polite" aria-atomic="true" className="flex items-start gap-1.5 text-sm wrap-anywhere text-emerald-800">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
          {shown.notice}
        </p>
      )}
      <ErrorNote error={shown?.ok === false ? shown.error : null} />
    </form>
  )
}

const Confirmation = ({
  text,
  effects,
  acknowledge,
  back,
}: {
  text: string
  effects?: string[]
  acknowledge: boolean
  back: () => void
}) => {
  const [approved, setApproved] = useState(false)
  const effectsId = useId()
  return (
    <div className="basis-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
      {effects && (
        <ul id={effectsId} className="mb-3 list-disc space-y-1 pl-4">
          {effects.map((effect) => (
            <li key={effect}>{effect}</li>
          ))}
        </ul>
      )}
      {acknowledge ? (
        <label className="flex items-start gap-2">
          <input
            className="mt-1 size-4 shrink-0"
            type="checkbox"
            required
            aria-describedby={effects && effectsId}
            checked={approved}
            onChange={(e) => {
              setApproved(e.target.checked)
            }}
          />
          {text}
        </label>
      ) : (
        <p className={effects ? 'font-medium' : undefined}>{text}</p>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="submit" className="button small danger" disabled={acknowledge && !approved}>
          Conferma
        </button>
        <button type="button" className="button small" onClick={back}>
          Indietro
        </button>
      </div>
    </div>
  )
}
