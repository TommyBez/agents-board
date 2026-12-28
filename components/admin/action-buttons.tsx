'use client'

import { useActionState, useState } from 'react'
import { useFormStatus } from 'react-dom'

import { SECONDARY_BUTTON } from '@/components/account/form-ui'
import { submitted } from '@/components/ui/action-form'
import { Modal, useDialog } from '@/components/ui/dialog'
import { ErrorNote } from '@/components/ui/error-note'
import type { ActionResult } from '@/lib/action-result'
import { cn } from '@/lib/utils'

export interface ActionConfirmation {
  title: string
  detail: string
  submit: string
}

export interface AdminAction {
  label: string
  danger?: boolean
  confirm?: ActionConfirmation
  action: () => Promise<ActionResult>
}

const chosenAction = (actions: AdminAction[], form: FormData) => {
  const label = form.get('action')
  const chosen = actions.find((action) => action.label === label)
  if (!chosen) {
    throw new Error('Unknown admin action', { cause: label })
  }
  return chosen
}

export const ActionButtons = ({ actions }: { actions: AdminAction[] }) => {
  const dialog = useDialog()
  const [confirming, setConfirming] = useState<string | null>(null)
  const [state, formAction, pending] = useActionState(
    submitted(
      async (form) => await chosenAction(actions, form).action(),
      () => {
        dialog.handleClose()
      }
    ),
    null
  )
  const [dismissed, setDismissed] = useState<ActionResult | null>(null)
  const shown = state === dismissed ? null : state
  const active = confirming === null ? undefined : actions.find((action) => action.label === confirming && action.confirm !== undefined)
  const dialogOpen = dialog.open && active !== undefined
  const close = () => {
    dialog.handleClose()
    setDismissed(state)
  }
  return (
    <>
      <form action={formAction} className="inline-flex flex-col items-end gap-1">
        <span className="flex flex-wrap gap-2">
          {actions.map((action) =>
            action.confirm ? (
              <button
                key={action.label}
                type="button"
                disabled={pending}
                aria-haspopup="dialog"
                className={cn(SECONDARY_BUTTON, action.danger === true && 'text-destructive')}
                onClick={() => {
                  setDismissed(state)
                  setConfirming(action.label)
                  dialog.handleShow()
                }}
              >
                {action.label}
              </button>
            ) : (
              <ActionButton key={action.label} {...action} />
            )
          )}
        </span>
        {shown?.ok === false && !dialogOpen && (
          <span role="alert" className="text-destructive max-w-56 text-right text-xs">
            {shown.error}
          </span>
        )}
      </form>
      {dialog.key > 0 && active?.confirm && (
        <Modal key={dialog.key} open={dialogOpen} title={active.confirm.title} busy={pending} onClose={close}>
          <form action={formAction} className="scroll-pane space-y-4 p-5">
            <input type="hidden" name="action" value={active.label} />
            <p className="text-secondary-foreground text-sm leading-relaxed">{active.confirm.detail}</p>
            <ErrorNote error={shown?.ok === false ? shown.error : null} />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button type="button" className="button" disabled={pending} onClick={close}>
                Annulla
              </button>
              <button type="submit" className={cn('button', active.danger === true ? 'danger' : 'primary')} disabled={pending}>
                {pending ? '…' : active.confirm.submit}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}

const ActionButton = ({ label, danger = false }: AdminAction) => {
  const { pending, data } = useFormStatus()
  return (
    <button type="submit" name="action" value={label} disabled={pending} className={cn(SECONDARY_BUTTON, danger && 'text-destructive')}>
      {pending && data?.get('action') === label ? '…' : label}
    </button>
  )
}
