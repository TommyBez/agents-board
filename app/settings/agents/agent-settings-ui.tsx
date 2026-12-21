'use client'

import { Check, Copy, RefreshCw } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useActionState, useEffect, useId, useState, useTransition } from 'react'
import type { ReactNode } from 'react'

import { submitted } from '@/components/ui/action-form'
import { copyText } from '@/components/ui/copy'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import type { ActionResult } from '@/lib/action-result'

const SMALL_BUTTON = 'button small'

interface ConnectionStatusProps {
  hasClients: boolean
  lastContact: string | null
}

export const ConnectionStatus = ({ hasClients, lastContact }: ConnectionStatusProps) => {
  const router = useRouter()
  const [refreshing, refresh] = useTransition()
  const [checked, setChecked] = useState(false)
  const unauthorized = checked && !refreshing ? 'Nessun accesso rilevato' : 'In attesa di autorizzazione'
  const awaiting = hasClients ? 'Applicazione autorizzata' : unauthorized
  return (
    <div className="bg-sidebar flex flex-wrap items-center justify-between gap-2 rounded-xl p-3">
      <output className="min-w-0 flex-1 basis-36 text-sm leading-relaxed wrap-anywhere">
        <span className="block font-medium">{lastContact === null ? awaiting : 'Ultimo contatto'}</span>
        {lastContact !== null && <span className="text-muted-foreground block">{lastContact}</span>}
      </output>
      <button
        type="button"
        className={SMALL_BUTTON}
        disabled={refreshing}
        onClick={() => {
          setChecked(true)
          refresh(() => {
            router.refresh()
          })
        }}
      >
        <RefreshCw className="size-3.5" aria-hidden /> {refreshing ? 'Verifica…' : 'Aggiorna stato'}
      </button>
    </div>
  )
}

export const CopyField = ({ label, value, forChat = false }: { label: string; value: string; forChat?: boolean }) => {
  const id = useId()
  const [expanded, setExpanded] = useState(false)
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copied = status === 'copied'
  const copyLabel = forChat ? 'Copia per la chat' : 'Copia'
  useEffect(() => {
    const reset = copied
      ? setTimeout(() => {
          setStatus('idle')
        }, 2000)
      : undefined
    return () => {
      clearTimeout(reset)
    }
  }, [copied])

  const copy = async () => {
    const done = await copyText(value)
    setStatus(done ? 'copied' : 'failed')
    if (!done) {
      setExpanded(true)
    }
  }

  const content = (
    <figure
      id={id}
      aria-label={label}
      className="bg-sidebar block min-w-0 flex-1 rounded-lg border px-3 py-2.5 font-mono text-[13px] leading-relaxed wrap-anywhere select-all"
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
          onClick={() => {
            void copy()
          }}
          className={forChat ? 'button small primary' : SMALL_BUTTON}
          aria-label={forChat ? undefined : `${copied ? 'Copiato' : 'Copia'} · ${label}`}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span className={forChat ? '' : 'hidden sm:inline'}>{copied ? 'Copiato' : copyLabel}</span>
        </button>
        {forChat && (
          <button
            type="button"
            className="text-primary min-h-9 rounded px-1 text-[13px] font-medium hover:underline"
            aria-expanded={expanded}
            aria-controls={id}
            onClick={() => {
              setExpanded(!expanded)
            }}
          >
            {expanded ? 'Nascondi' : 'Mostra testo'}
          </button>
        )}
      </div>
      {forChat && <div hidden={!expanded}>{content}</div>}
      <output className="sr-only">{copied ? 'Copiato negli appunti' : ''}</output>
      {status === 'failed' && (
        <p role="alert" className="text-destructive text-xs">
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

export const ConfirmAction = ({ label, name, title, consequence, action }: ConfirmActionProps) => {
  const dialog = useDialog()
  return (
    <>
      <button type="button" className={SMALL_BUTTON} aria-label={`${label} ${name}`} aria-haspopup="dialog" onClick={dialog.handleShow}>
        {label}
      </button>
      {dialog.key > 0 && (
        <ConfirmDialog key={dialog.key} open={dialog.open} title={title} confirm={label} action={action} onClose={dialog.handleClose}>
          <strong>{name}</strong> {consequence}
        </ConfirmDialog>
      )}
    </>
  )
}

export const RefreshButton = ({ children }: { children: ReactNode }) => {
  const router = useRouter()
  return (
    <button
      type="button"
      className={SMALL_BUTTON}
      onClick={() => {
        router.refresh()
      }}
    >
      <RefreshCw aria-hidden />
      {children}
    </button>
  )
}

export const ReceiptForm = ({ label, request }: { label: string; request: () => Promise<ActionResult> }) => {
  const [result, formAction, busy] = useActionState(submitted(request), null)
  return (
    <>
      <form action={formAction}>
        <button type="submit" disabled={busy} className={SMALL_BUTTON}>
          {busy ? 'Avvio…' : label}
        </button>
      </form>
      {result?.ok === false && (
        <p role="alert" className="text-destructive basis-full">
          {result.error}
        </p>
      )}
    </>
  )
}

export const AwaitingConnection = () => {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        router.refresh()
      }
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
