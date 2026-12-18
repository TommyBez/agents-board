'use client'

import { useActionState, useEffect, useId, useState, useTransition, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { Check, Copy, RefreshCw } from 'lucide-react'
import { copyText } from '@/components/ui/copy'
import { submitted } from '@/components/ui/action-form'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import type { ActionResult } from '@/lib/action-result'

const SMALL_BUTTON = 'button small'

interface ConnectionStatusProps {
  hasClients: boolean
  lastContact: string | null
}

export function ConnectionStatus({ hasClients, lastContact }: ConnectionStatusProps) {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  const [checked, setChecked] = useState(false)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-sidebar p-3">
      <div role="status" className="min-w-0 flex-1 basis-36 text-sm leading-relaxed wrap-anywhere">
        <p className="font-medium">
          {lastContact
            ? 'Ultimo contatto'
            : hasClients
              ? 'Applicazione autorizzata'
              : checked && !refreshing
                ? 'Nessun accesso rilevato'
                : 'In attesa di autorizzazione'}
        </p>
        {lastContact && <p className="text-muted-foreground">{lastContact}</p>}
      </div>
      <button
        type="button"
        className={SMALL_BUTTON}
        disabled={refreshing}
        onClick={() => {
          setChecked(true)
          refresh(() => router.refresh())
        }}
      >
        <RefreshCw className="size-3.5" aria-hidden /> {refreshing ? 'Verifica…' : 'Aggiorna stato'}
      </button>
    </div>
  )
}

export function CopyField({ label, value, forChat = false }: { label: string; value: string; forChat?: boolean }) {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copied = status === 'copied'
  useEffect(() => {
    if (!copied) return
    const reset = setTimeout(() => setStatus('idle'), 2000)
    return () => clearTimeout(reset)
  }, [copied])

  async function copy() {
    const done = await copyText(value)
    setStatus(done ? 'copied' : 'failed')
    if (!done) setExpanded(true)
  }

  const content = (
    <figure
      id={id}
      aria-label={label}
      className="block min-w-0 flex-1 rounded-lg border bg-sidebar px-3 py-2.5 font-mono text-[13px] leading-relaxed wrap-anywhere select-all"
    >
      <code>{value}</code>
    </figure>
  )
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {!forChat && content}
        <button
          type="button"
          onClick={copy}
          className={forChat ? 'button small primary' : SMALL_BUTTON}
          aria-label={forChat ? undefined : `${copied ? 'Copiato' : 'Copia'} · ${label}`}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span className={forChat ? '' : 'hidden sm:inline'}>{copied ? 'Copiato' : forChat ? 'Copia per la chat' : 'Copia'}</span>
        </button>
        {forChat && (
          <button
            type="button"
            className="min-h-9 rounded px-1 text-[13px] font-medium text-primary hover:underline"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? 'Nascondi' : 'Mostra testo'}
          </button>
        )}
      </div>
      {forChat && <div hidden={!expanded}>{content}</div>}
      <span role="status" className="sr-only">
        {copied ? 'Copiato negli appunti' : ''}
      </span>
      {status === 'failed' && (
        <p role="alert" className="text-xs text-destructive">
          Copia non riuscita.
        </p>
      )}
    </div>
  )
}

interface ConfirmActionProps {
  label: string
  name: string
  title: string
  consequence: string
  action: () => Promise<ActionResult>
}

export function ConfirmAction({ label, name, title, consequence, action }: ConfirmActionProps) {
  const dialog = useDialog()
  return (
    <>
      <button
        type="button"
        className={SMALL_BUTTON}
        aria-label={`${label} ${name}`}
        aria-haspopup="dialog"
        onClick={dialog.show}
      >
        {label}
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog
          key={dialog.key}
          open={dialog.open}
          title={title}
          confirm={label}
          action={action}
          onClose={dialog.close}
        >
          <strong>{name}</strong> {consequence}
        </ConfirmDialog>
      )}
    </>
  )
}

export function RefreshButton({ children }: { children: ReactNode }) {
  const router = useRouter()
  return (
    <button type="button" className={SMALL_BUTTON} onClick={() => router.refresh()}>
      <RefreshCw aria-hidden />
      {children}
    </button>
  )
}

export function ReceiptForm({ label, request }: { label: string; request: () => Promise<ActionResult> }) {
  const [result, formAction, busy] = useActionState(submitted(request), null)
  return (
    <>
      <form action={formAction}>
        <button disabled={busy} className={SMALL_BUTTON}>
          {busy ? 'Avvio…' : label}
        </button>
      </form>
      {result?.ok === false && (
        <p role="alert" className="basis-full text-destructive">
          {result.error}
        </p>
      )}
    </>
  )
}

export function AwaitingConnection() {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    const timer = setInterval(refresh, 8000)
    window.addEventListener('focus', refresh)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [router])
  return null
}
