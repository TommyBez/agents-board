'use client'

import { useState, useTransition } from 'react'
import { Check, Copy } from 'lucide-react'
import { forgetAgentIdentity, revokeAgentClient } from './actions'

const SMALL_BUTTON =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50'

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false)
  const [failed, setFailed] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setFailed(false)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setFailed(true)
    }
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-2">
        <code aria-label={label} className="min-w-0 flex-1 rounded-md bg-muted px-2.5 py-2 font-mono text-xs leading-relaxed break-all">
          {value}
        </code>
        <button type="button" onClick={copy} className={SMALL_BUTTON} aria-label={`Copia: ${label}`}>
          {copied ? <Check className="size-3.5" aria-hidden /> : <Copy className="size-3.5" aria-hidden />}
          {copied ? 'Copiato' : 'Copia'}
        </button>
      </div>
      <span role="status" className="sr-only">
        {copied ? 'Copiato negli appunti' : ''}
      </span>
      {failed && (
        <p role="alert" className="text-xs text-destructive">
          Non è stato possibile copiare: seleziona il testo e copialo a mano.
        </p>
      )}
    </div>
  )
}

/** Revoke button with an inline confirmation step, so one click never cuts an agent off by mistake. */
export function RevokeButton({ kind, id, name }: { kind: 'client' | 'identity'; id: string; name: string }) {
  const [confirming, setConfirming] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const label = kind === 'client' ? 'Revoca' : 'Elimina'

  function run() {
    startTransition(async () => {
      const result = kind === 'client' ? await revokeAgentClient(id) : await forgetAgentIdentity(id)
      if (!result.ok) setError(result.error ?? 'Operazione non riuscita.')
      setConfirming(false)
    })
  }

  return (
    <div className="flex flex-col items-end gap-1">
      {confirming ? (
        <div className="flex gap-1.5">
          <button type="button" onClick={run} disabled={isPending} className={`${SMALL_BUTTON} border-destructive text-destructive`}>
            {isPending ? 'Attendi…' : `Conferma: ${label.toLowerCase()}`}
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={isPending} className={SMALL_BUTTON}>
            Annulla
          </button>
        </div>
      ) : (
        <button type="button" onClick={() => setConfirming(true)} className={SMALL_BUTTON} aria-label={`${label} ${name}`}>
          {label}
        </button>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
