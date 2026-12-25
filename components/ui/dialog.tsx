import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { X } from 'lucide-react'
import { createContext, use, useCallback, useLayoutEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

import { cn } from '@/lib/utils'

import { useSubmission } from './action-form'
import type { ActionDone, FormAction } from './action-form'
import { Button } from './button'
import type { ButtonProps } from './button'
import { ErrorNote } from './error-note'

interface DialogState {
  open: boolean
  handleClose: () => void
}

const DialogContext = createContext<DialogState>({
  open: false,
  handleClose: () => {
    throw new Error('No dialog to close')
  },
})

export const useDialogState = () => use(DialogContext)

export const useDialog = () => {
  const [dialog, setDialog] = useState({ key: 0, open: false })
  const onOpenChange = useCallback((open: boolean) => {
    setDialog(({ key }) => ({ key: open ? key + 1 : key, open }))
  }, [])
  const handleClose = useCallback(() => {
    onOpenChange(false)
  }, [onOpenChange])
  useLayoutEffect(() => handleClose, [handleClose])
  const state = useMemo(() => ({ open: dialog.open, handleClose }), [dialog.open, handleClose])
  return {
    popover: { open: dialog.open, onOpenChange },
    handleClose,
    handleShow: () => {
      onOpenChange(true)
    },
    show: (element: ReactNode) =>
      dialog.key > 0 && (
        <DialogContext key={dialog.key} value={state}>
          {element}
        </DialogContext>
      ),
  }
}

export const useOpenDialog = () => {
  const { handleShow, show } = useDialog()
  const [element, setElement] = useState<ReactNode>(null)
  const open = (next: ReactNode) => {
    setElement(next)
    handleShow()
  }
  return [show(element), open] as const
}

export const DialogButton = ({ dialog, ...button }: ButtonProps & { dialog: ReactNode }) => {
  const { handleShow, show } = useDialog()
  return (
    <>
      <Button aria-haspopup="dialog" {...button} onClick={handleShow} />
      {show(dialog)}
    </>
  )
}

interface ModalProps {
  title: string
  children: ReactNode
  className?: string
  busy?: boolean
}

export const Modal = ({ title, children, className, busy = false }: ModalProps) => {
  const { open, handleClose } = useDialogState()
  return (
    <Dialog
      open={open}
      onOpenChange={(next, details) => {
        if (busy) {
          details.cancel()
        } else if (!next) {
          handleClose()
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
}

export interface FormDialogProps {
  title: string
  children: ReactNode
  submit: string
  cancel?: string
  danger?: boolean
  disabled?: boolean
  action: FormAction
  onSuccess?: (result: ActionDone) => void
}

export const FormDialog = ({
  title,
  children,
  submit,
  cancel = 'Annulla',
  danger = false,
  disabled = false,
  action,
  onSuccess,
}: FormDialogProps) => {
  const { handleClose } = useDialogState()
  const { form, pending, error } = useSubmission(action, (result) => {
    handleClose()
    onSuccess?.(result)
  })
  return (
    <Modal title={title} busy={pending}>
      <form {...form} className="scroll-pane space-y-4 p-5">
        <fieldset className="min-w-0 space-y-4" disabled={pending}>
          {children}
        </fieldset>
        <ErrorNote error={error} />
        <div className="flex justify-end gap-2">
          <Button label={cancel} disabled={pending} onClick={handleClose} />
          <Button label={submit} type="submit" className={danger ? 'danger' : 'primary'} disabled={pending || disabled} />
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
