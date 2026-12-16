'use client'

import { useState, useTransition, type ReactNode } from 'react'
import { Dialog, DialogBackdrop, DialogClose, DialogContent, DialogTitle } from '@ui-sdk/react/dialog'
import { Menu, MenuContent, MenuItem, MenuTrigger } from '@ui-sdk/react/menu'
import { toast, Toast, ToastAction, ToastClose, ToastDescription, ToastRegion, ToastTitle } from '@ui-sdk/react/toast'
import { CircleAlert, LoaderCircle, X, type LucideIcon } from 'lucide-react'
import type { ActionResult } from '@/lib/member-action'
import { cn } from '@/lib/utils'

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

export function ConfirmDialog({
  title,
  children,
  confirm,
  cancel = 'Annulla',
  action,
  onConfirm,
  onClose,
}: {
  title: string
  children: ReactNode
  confirm: string
  cancel?: string
  action: Pick<ReturnType<typeof useAction>, 'pending' | 'error'>
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Modal title={title} onClose={onClose} busy={action.pending}>
      <div className="space-y-4 p-5">
        <p className="text-sm text-secondary-foreground">{children}</p>
        <ErrorNote error={action.error} />
        <div className="flex justify-end gap-2">
          <button type="button" className="button" disabled={action.pending} onClick={onClose}>
            {cancel}
          </button>
          <button type="button" className="button danger" disabled={action.pending} onClick={onConfirm}>
            {confirm}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export async function copyText(text: string, done: string, failed: string) {
  try {
    await navigator.clipboard.writeText(text)
    toast(done)
  } catch {
    toast(failed)
  }
}

export function copyLink(path: string) {
  return copyText(new URL(path, window.location.origin).href, 'Link copiato', 'Copia del link non riuscita.')
}

export function Notifications() {
  return (
    <ToastRegion
      align="center"
      side="top"
      maxVisible={2}
      className="pointer-events-none fixed top-3 left-1/2 z-[100] flex w-max max-w-[calc(100vw-24px)] [&_ol]:space-y-2 -translate-x-1/2 flex-col items-center gap-1.5 sm:max-w-[410px]"
    >
      {() => (
        <Toast className="pointer-events-none flex max-w-full items-center gap-2 rounded-xl bg-foreground py-2 pr-2 pl-4 text-sm text-white shadow-lg">
          <div className="min-w-0 flex-1">
            <ToastTitle className="font-medium" />
            <ToastDescription className="text-white/75" />
          </div>
          <ToastAction className="pointer-events-auto rounded px-2 py-1 font-semibold text-[#c5f58b] hover:bg-white/10 empty:hidden" />
          <ToastClose
            className="pointer-events-auto grid size-7 place-items-center rounded text-white/75 hover:bg-white/10"
            aria-label="Chiudi notifica"
          >
            <X size={15} />
          </ToastClose>
        </Toast>
      )}
    </ToastRegion>
  )
}

interface Option {
  title: string
  icon?: LucideIcon
  run: () => void
  danger?: boolean
}

export function Options({
  title,
  children,
  items,
  disabled,
  header,
}: {
  title: string
  children: ReactNode
  items: (Option | false | null | undefined)[]
  header?: ReactNode
  disabled?: boolean
}) {
  return (
    <Menu>
      <MenuTrigger aria-label={title} title={title} disabled={disabled} className="icon-btn">
        {children}
      </MenuTrigger>
      <MenuContent className="surface menu" align="end" sideOffset={5} collisionPadding={8}>
        {header}
        {items.map(
          (item) =>
            item && (
              <MenuItem
                key={item.title}
                value={item.title}
                onSelect={item.run}
                className={cn('menu-item', item.danger && 'text-destructive')}
              >
                {item.icon && <item.icon />}
                {item.title}
              </MenuItem>
            ),
        )}
      </MenuContent>
    </Menu>
  )
}

export function Empty({
  icon: Icon,
  title,
  action,
}: {
  icon: LucideIcon
  title: string
  action?: ReactNode
}) {
  return (
    <div className="mx-auto flex max-w-sm flex-col items-center gap-2 p-6 text-center">
      <div className="mb-2 grid size-12 place-items-center rounded-2xl bg-accent text-primary">
        <Icon size={23} strokeWidth={1.7} />
      </div>
      <h2 className="text-lg font-semibold tracking-tight text-balance">{title}</h2>
      {action && <div className="mt-3">{action}</div>}
    </div>
  )
}

export function ErrorNote({ error, retry }: { error: string | null; retry?: () => void }) {
  return error ? (
    <div role="alert" className="flex items-start gap-2 rounded-lg bg-destructive/5 px-3 py-2 text-[13px] text-destructive">
      <CircleAlert className="mt-0.5 size-4 shrink-0" />
      <span className="min-w-0 flex-1">{error}</span>
      {retry && (
        <button type="button" className="font-semibold underline" onClick={retry}>
          Riprova
        </button>
      )}
    </div>
  ) : null
}

export function Loading() {
  return (
    <div role="status" className="subtle flex items-center justify-center gap-2 p-6">
      <LoaderCircle size={16} className="animate-spin" /> Caricamento…
    </div>
  )
}

export function More({
  list,
  label = 'Carica altri',
}: {
  list: { more: boolean; loadingMore: boolean; next: () => void; failed: boolean; retry: () => void }
  label?: string
}) {
  if (list.failed) return <ErrorNote error="Aggiornamento non riuscito." retry={list.retry} />
  return list.more ? (
    <button type="button" className="button small mx-auto my-2 flex" onClick={list.next} disabled={list.loadingMore}>
      {list.loadingMore && <LoaderCircle className="animate-spin" />}
      {label}
    </button>
  ) : null
}

export function useAction() {
  const [pending, start] = useTransition()
  const [error, setError] = useState<string | null>(null)
  function run(action: () => Promise<ActionResult>, done?: (result: Extract<ActionResult, { ok: true }>) => void) {
    if (pending) return
    setError(null)
    start(async () => {
      try {
        const result = await action()
        if (!result.ok) {
          setError(result.error)
          return
        }
        if (result.warning) toast(result.warning)
        done?.(result)
      } catch {
        setError('Connessione interrotta. Verifica gli aggiornamenti prima di riprovare.')
      }
    })
  }
  return { pending, error, run, clear: () => setError(null) }
}
