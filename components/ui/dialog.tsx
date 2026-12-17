'use client'

import type { ReactNode } from 'react'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { X } from 'lucide-react'
import type { ActionResult } from '@/lib/action-result'
import { cn } from '@/lib/utils'
import { ErrorNote } from './error-note'
import { useAction, type ActionDone } from './use-action'

export function Modal({
  title,
  children,
  onClose,
  className,
  busy,
}: {
  title: string
  children: ReactNode
  onClose: () => void
  className?: string
  busy?: boolean
}) {
  return (
    <Dialog
      open
      onOpenChange={(open, details) => {
        if (busy) details.cancel()
        else if (!open) onClose()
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
}

interface ConfirmDialogProps {
  title: string
  children: ReactNode
  confirm: string
  cancel?: string
  onConfirm: () => Promise<ActionResult>
  onDone?: ActionDone
  onClose: () => void
}

export function ConfirmDialog({ title, children, confirm, cancel = 'Annulla', onConfirm, onDone, onClose }: ConfirmDialogProps) {
  const { pending, error, run } = useAction()
  return (
    <Modal title={title} onClose={onClose} busy={pending}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-secondary-foreground">{children}</p>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={pending} onClick={onClose}>
            {cancel}
          </button>
          <button
            type="button"
            className="button danger"
            disabled={pending}
            onClick={() =>
              run(onConfirm, (result) => {
                onClose()
                onDone?.(result)
              })
            }
          >
            {confirm}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export interface FormDialogProps {
  title: string
  children: ReactNode
  submit: string
  cancel?: string
  danger?: boolean
  disabled?: boolean
  onSubmit: () => Promise<ActionResult>
  onDone?: ActionDone
  onClose: () => void
}

export function FormDialog({ title, children, submit, cancel = 'Annulla', danger, disabled, onSubmit, onDone, onClose }: FormDialogProps) {
  const { pending, error, run } = useAction()
  return (
    <Modal title={title} onClose={onClose} busy={pending}>
      <form
        className="scroll-pane space-y-4 p-5"
        onSubmit={(event) => {
          event.preventDefault()
          run(onSubmit, (result) => {
            onClose()
            onDone?.(result)
          })
        }}
      >
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          {children}
        </fieldset>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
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
