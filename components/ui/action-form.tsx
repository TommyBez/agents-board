'use client'

import { toast } from '@ui-sdk/react/toast'
import { Check, LoaderCircle } from 'lucide-react'
import { unstable_rethrow } from 'next/navigation'
import { startTransition, useActionState, useState } from 'react'
import type { ReactNode, SubmitEvent, SyntheticEvent } from 'react'

import type { ActionResult } from '@/lib/action-result'
import { cn } from '@/lib/utils'

import { Button } from './button'
import type { ButtonProps } from './button'
import { ErrorNote } from './error-note'

type ActionDone = Extract<ActionResult, { ok: true }>
export type FormAction = (form: FormData) => Promise<ActionResult>

const CONNECTION_LOST = 'Connessione interrotta. Verifica gli aggiornamenti prima di riprovare.'

export const attempt = async (call: () => Promise<ActionResult>): Promise<ActionResult> => {
  try {
    return await call()
  } catch (error) {
    unstable_rethrow(error)
    return { ok: false, error: CONNECTION_LOST }
  }
}

export const attemptOrToast = async (call: () => Promise<ActionResult>, done?: string): Promise<boolean> => {
  const { ok, error } = await attempt(call)
  const message = ok ? done : error
  if (message !== undefined) {
    toast(message)
  }
  return ok
}

export const toastWithAction = (message: string, label: string, onAction: () => unknown) => {
  toast(message, { action: { label, onAction } })
}

export const useSubmission = (action: FormAction, onSuccess?: (result: ActionDone) => void) => {
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const [state, formAction, pending] = useActionState(async (_: ActionResult | null, form: FormData): Promise<ActionResult> => {
    const result = await attempt(async () => await action(form))
    if (result.ok) {
      if (result.warning !== undefined) {
        toast(result.warning)
      }
      startTransition(() => {
        onSuccess?.(result)
      })
    }
    return result
  }, null)
  const shown = state === dismissed ? null : state
  return {
    pending,
    done: state?.ok === true,
    saved: shown?.ok === true ? shown : null,
    error: shown?.ok === false ? shown.error : null,
    dismiss: () => {
      setDismissed(state)
    },
    form: {
      action: formAction,
      onReset: (event: SyntheticEvent<HTMLFormElement>) => {
        if (state?.ok === false) {
          event.preventDefault()
          for (const consent of event.currentTarget.querySelectorAll<HTMLInputElement>('input[type=checkbox]:required')) {
            consent.checked = false
          }
        }
      },
    },
  }
}

export interface ActionFormProps {
  action: FormAction
  onSuccess?: (result: ActionDone) => void
  confirm?: string
  className?: string
  children: ReactNode
}

export const ActionForm = ({ action, onSuccess, confirm, className, children }: ActionFormProps) => {
  const [approved, setApproved] = useState<boolean | null>(null)
  const { form, pending, saved, error, dismiss } = useSubmission(action, (result) => {
    setApproved(null)
    onSuccess?.(result)
  })
  const submit = (event: SubmitEvent<HTMLFormElement>) => {
    if (confirm !== undefined && approved === null) {
      event.preventDefault()
      setApproved(false)
    }
  }
  return (
    <form {...form} onSubmit={submit} onChange={dismiss} className="min-w-0 space-y-2" aria-busy={pending}>
      <fieldset disabled={pending} className={cn('min-w-0 disabled:opacity-70', className)}>
        {children}
        {approved !== null && confirm !== undefined && (
          <div className="basis-full rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
            <label className="flex items-start gap-2">
              <input
                className="mt-1 size-4 shrink-0"
                type="checkbox"
                required
                checked={approved}
                onChange={(e) => {
                  setApproved(e.target.checked)
                }}
              />
              {confirm}
            </label>
            <div className="mt-3 flex flex-wrap gap-2">
              <Button label="Conferma" type="submit" className="small danger" disabled={!approved} />
              <Button
                label="Indietro"
                className="small"
                onClick={() => {
                  setApproved(null)
                }}
              />
            </div>
          </div>
        )}
      </fieldset>
      {pending && (
        <span aria-live="polite" aria-atomic="true" className="text-muted-foreground inline-flex items-center gap-1.5 text-xs">
          <LoaderCircle aria-hidden size={14} className="animate-spin" />
          Un momento…
        </span>
      )}
      {saved?.notice !== undefined && !pending && (
        <p aria-live="polite" aria-atomic="true" className="flex items-start gap-1.5 text-sm wrap-anywhere text-emerald-800">
          <Check aria-hidden className="mt-0.5 size-4 shrink-0" />
          {saved.notice}
        </p>
      )}
      <ErrorNote error={error} />
    </form>
  )
}

export const ActionButton = ({ action, confirm, ...button }: ButtonProps & Pick<ActionFormProps, 'action' | 'confirm'>) => (
  <ActionForm action={action} confirm={confirm} className="space-y-2">
    <Button type="submit" {...button} />
  </ActionForm>
)
