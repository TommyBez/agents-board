'use client'

import { Check, Copy } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'

import { copyText } from '@/components/ui/copy'
import { ConfirmDialog, useDialog } from '@/components/ui/dialog'
import type { ActionResult } from '@/lib/action-result'

const SMALL_BUTTON = 'button small'

export const CopyField = ({ label, value }: { label: string; value: string }) => {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copied = status === 'copied'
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
  }

  const content = (
    <figure
      aria-label={label}
      className="bg-sidebar block min-w-0 flex-1 rounded-lg border px-3 py-2.5 font-mono text-[13px] leading-relaxed wrap-anywhere select-all"
    >
      <code>{value}</code>
    </figure>
  )
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        {content}
        <button
          type="button"
          onClick={() => {
            void copy()
          }}
          className={SMALL_BUTTON}
          aria-label={`${copied ? 'Copiato' : 'Copia'} · ${label}`}
        >
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          <span className="hidden sm:inline">{copied ? 'Copiato' : 'Copia'}</span>
        </button>
      </div>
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

export const RefreshOnFocus = () => {
  const router = useRouter()
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') {
        router.refresh()
      }
    }
    window.addEventListener('focus', refresh)
    return () => {
      window.removeEventListener('focus', refresh)
    }
  }, [router])
  return null
}
