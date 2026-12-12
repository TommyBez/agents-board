'use client'

import { useState, useTransition } from 'react'
import { Radio, RefreshCw } from 'lucide-react'
import { Modal, ErrorNote } from '@/components/bacheca/ui'
import type { EventAction } from '@/lib/mcp/events/manage'
import { changeBoardEvents } from './actions'

const states: Record<string, string> = {
  off: 'Disattivati',
  stopped: 'Disattivati',
  expired: 'Scaduti',
  failed: 'Attivazione fallita',
  starting: 'Attivazione incompleta',
  pending: 'In attivazione',
  active: 'Attivi',
  needs_auth: 'Accesso richiesto',
  stopping: 'Disattivazione incompleta',
  unavailable: 'Non disponibili',
}

export function BoardEvents({ initial }: { initial: string }) {
  const [status, setStatus] = useState(initial)
  const [confirm, setConfirm] = useState<'start' | 'stop' | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, start] = useTransition()
  const enabled = ['pending', 'active', 'stopping', 'needs_auth', 'unavailable'].includes(status)
  const active = status === 'active'

  function run(action: EventAction) {
    setError(null)
    start(async () => {
      try {
        const result = await changeBoardEvents(action)
        if ('error' in result) return setError(result.error)
        if (result.url) return window.location.assign(result.url)
        setStatus(result.status)
        setConfirm(null)
      } catch {
        setError('Connessione interrotta. Riprova.')
      }
    })
  }
  return (
    <section aria-labelledby="events-title" className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-3">
        <div className="flex items-center gap-3">
          <Radio aria-hidden size={19} className={active ? 'text-primary' : 'text-muted-foreground'} />
          <div>
            <h2 id="events-title" className="text-sm font-semibold">
              Eventi MCP
            </h2>
            <p role="status" className="text-xs text-muted-foreground">
              {states[status] ?? 'Non disponibili'}
            </p>
          </div>
        </div>
        <div className="ml-auto flex items-center gap-2">
          {enabled && status !== 'stopping' && (
            <button type="button" className="button small" onClick={() => run('check')} disabled={busy}>
              <RefreshCw size={14} className={busy && !confirm ? 'animate-spin' : ''} />
              {status === 'needs_auth' ? 'Autorizza' : 'Verifica'}
            </button>
          )}
          <button
            type="button"
            className="button small"
            aria-haspopup="dialog"
            disabled={busy}
            onClick={() => {
              setError(null)
              setConfirm(enabled ? 'stop' : 'start')
            }}
          >
            {enabled ? 'Disattiva' : 'Attiva'}
          </button>
        </div>
      </div>
      {!confirm && <ErrorNote error={error} />}
      {confirm && (
        <Modal
          title={confirm === 'start' ? 'Attivare gli eventi MCP?' : 'Disattivare gli eventi MCP?'}
          onClose={() => setConfirm(null)}
          busy={busy}
        >
          <div className="space-y-4 p-5 text-sm">
            <p>
              {confirm === 'start'
                ? 'Vercel conteggia un trigger per ogni messaggio o risposta che inoltra, anche senza agenti in ascolto.'
                : 'Tutte le applicazioni smetteranno di ricevere notifiche sui nuovi messaggi.'}
            </p>
            <ErrorNote error={error} />
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className="button" disabled={busy} onClick={() => setConfirm(null)}>
                Annulla
              </button>
              <button
                type="button"
                className={confirm === 'start' ? 'button primary' : 'button danger'}
                disabled={busy}
                onClick={() => run(confirm)}
              >
                {busy ? 'Attendi…' : confirm === 'start' ? 'Attiva con Vercel' : 'Disattiva'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </section>
  )
}
