import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { X } from 'lucide-react'
import { useActionState, useLayoutEffect, useState } from 'react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { submitted } from './action-form'
import type { ActionDone, FormAction } from './action-form'
import type { Audience } from './audience'
import { ErrorNote } from './error-note'

export const useDialog = () => {
  const [dialog, setDialog] = useState({ key: 0, open: false })
  useLayoutEffect(
    () => () => {
      setDialog((current) => ({ ...current, open: false }))
    },
    []
  )
  return {
    key: dialog.key,
    open: dialog.open,
    handleShow: () => {
      setDialog((current) => ({ key: current.key + 1, open: true }))
    },
    handleClose: () => {
      setDialog((current) => ({ ...current, open: false }))
    },
  }
}

export interface ModalProps {
  open: boolean
  title: string
  children: ReactNode
  onClose: () => void
  className?: string
  busy?: boolean
}

export const Modal = ({ open, title, children, onClose, className, busy = false }: ModalProps) => (
  <Dialog
    open={open}
    onOpenChange={(next, details) => {
      if (busy) {
        details.cancel()
      } else if (!next) {
        onClose()
      }
    }}
  >
    <DialogBackdrop className="overlay" />
    <DialogContent className={cn('modal surface', className)}>
      <div className="flex shrink-0 items-center justify-between border-b px-4 py-3 sm:px-5">
        <DialogTitle className="text-[17px] font-semibold tracking-tight">{title}</DialogTitle>
        <DialogClose aria-label="Chiudi" className="icon-btn" disabled={busy}>
          <X />
        </DialogClose>
      </div>
      {children}
    </DialogContent>
  </Dialog>
)

export interface FormDialogProps {
  open: boolean
  title: string
  children: ReactNode
  submit: string
  cancel?: string
  danger?: boolean
  disabled?: boolean
  audience?: Audience
  action: FormAction
  onSuccess?: (result: ActionDone) => void
  onClose: () => void
}

export const FormDialog = ({
  children,
  submit,
  cancel = 'Annulla',
  danger = false,
  disabled = false,
  audience,
  action,
  onSuccess,
  ...modal
}: FormDialogProps) => {
  const { onClose } = modal
  const [state, formAction, pending] = useActionState(
    submitted(action, (result) => {
      onClose()
      onSuccess?.(result)
    }),
    null
  )
  return (
    <Modal {...modal} busy={pending}>
      <form action={formAction} className="scroll-pane space-y-4 p-5">
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          {children}
        </fieldset>
        <ErrorNote error={state?.ok === false ? state.error : null} />
        <div className="@container flex flex-wrap items-center justify-end gap-2">
          {audience?.line}
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            {cancel}
          </button>
          <button type="submit" className={cn('button', danger ? 'danger' : 'primary')} disabled={pending || disabled}>
            {submit}
          </button>
        </div>
      </form>
    </Modal>
  )
}

type ConfirmDialogProps = Omit<FormDialogProps, 'submit' | 'danger' | 'disabled'> & { confirm: string }

export const ConfirmDialog = ({ confirm, children, ...dialog }: ConfirmDialogProps) => (
  <FormDialog {...dialog} submit={confirm} danger>
    <p className="text-secondary-foreground text-sm">{children}</p>
  </FormDialog>
)
